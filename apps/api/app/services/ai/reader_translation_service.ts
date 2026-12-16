import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import {
  getLanguageAdapter,
  sentenceAround,
  textSentences,
  type SentenceTranslationView,
  type SentenceTranslationsView,
  type TranslationErrorCode,
  type TranslationScope,
  type WordTranslationView,
} from '@prosa/shared'
import TranslationUnavailableException from '#exceptions/translation_unavailable_exception'
import AiCall, { type AiCallStatus } from '#models/ai_call'
import ReaderTranslation from '#models/reader_translation'
import Text from '#models/text'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService, { type AiKey } from '#services/ai/ai_key_service'
import { AiError, type AiUsage } from '#services/ai/ai_provider'
import {
  BATCH_SCHEMA,
  MAX_BATCH_CHARS,
  MAX_BATCH_SENTENCES,
  MAX_SENTENCE_CHARS,
  MAX_TERM_CHARS,
  RESPONSE_SCHEMA,
  batchPrompt,
  batchSystemPrompt,
  paragraphAround,
  parseBatch,
  parseTranslation,
  sentenceKey,
  sentencePrompt,
  sentenceSystemPrompt,
  termKey,
  termPrompt,
  termSystemPrompt,
} from '#services/ai/reader_translation'
import Clock from '#services/clock'

/** Código do Postgres para chave única repetida. */
const UNIQUE_VIOLATION = '23505'

/** Como cada tradução aparece em ai_calls.purpose. */
const PURPOSE: Record<TranslationScope, string> = {
  palavra: 'traducao_palavra',
  frase: 'traducao',
}
/** As frases do modo "com apoio" (VUL-48), várias numa chamada. */
const BATCH_PURPOSE = 'traducao_frases'

const invalid = (field: string, rule: string, message: string) =>
  new errors.E_VALIDATION_ERROR([{ field, rule, message }])

/** Um pedido à IA, já montado: `parse` confere a resposta (null: não serve). */
interface Request<T> {
  purpose: string
  /** Quantas frases (ou palavras) vão no pedido, para ai_calls.items. */
  items: number
  text: Text
  system: string
  prompt: string
  schema: Record<string, unknown>
  parse: (json: unknown) => Promise<T | null>
}

/** O que uma chamada deu: o resultado, ou o que fazer em seguida. */
type Outcome<T> = { value: T; model: string } | { next: 'key' | 'retry' | 'stop' }

/**
 * As traduções do menu do leitor, só sob pedido:
 *
 * - `word`: a palavra (ou o trecho) no sentido da frase, para a leitura
 *   rápida. A frase vai inteira para a IA, com a palavra marcada, e volta
 *   só a palavra ("like" gostar ou "like" como);
 * - `sentence`: a frase inteira, com o parágrafo como contexto.
 *
 * Regras das duas:
 * - a palavra e a frase saem do texto no servidor (sentenceAround, com o
 *   locale do adapter);
 * - o que já foi traduzido para o usuário volta do banco sem chamar a IA
 *   (reader_translations, de qualquer texto dele);
 * - a IA é a escolhida em Configurações, na ordem de AiKeyService.keys: as
 *   chaves do usuário e depois as do app, que respeitam os limites de
 *   gasto. Uma chave que falha passa a vez sem gastar a tentativa; uma
 *   resposta que não serve é tentada mais uma vez;
 * - cada chamada entra em ai_calls (`traducao_palavra` ou `traducao`);
 * - não contam como ajuda nos cards (decisão da VUL-22): a ajuda contada é
 *   a do painel da marca.
 *
 * Sem IA, nada trava: responde o motivo (TranslationUnavailableException).
 */
@inject()
export default class ReaderTranslationService {
  constructor(
    private clock: Clock,
    private aiKeys: AiKeyService
  ) {}

  async word(
    user: Owner,
    textId: number,
    charStart: number,
    charEnd: number
  ): Promise<WordTranslationView> {
    const text = await this.findText(user, textId, charStart, charEnd)

    // o trecho do menu, sem os espaços das pontas
    const raw = text.body.slice(charStart, charEnd)
    const start = charStart + (raw.length - raw.trimStart().length)
    const end = charEnd - (raw.length - raw.trimEnd().length)
    const term = text.body.slice(start, end)
    if (!/[\p{L}\p{N}]/u.test(term))
      throw invalid('charStart', 'words', 'Não há palavra nesse trecho')
    if (term.length > MAX_TERM_CHARS) {
      throw invalid('charEnd', 'length', `Trecho longo demais (máximo de ${MAX_TERM_CHARS} letras)`)
    }

    const sentence = this.sentenceOf(text, start, end)
    const at = { start: start - sentence.start, end: end - sentence.start }
    const view = { term: { text: term, start, end }, sentence }

    const translation = await this.cachedOrNew(
      user,
      'palavra',
      {
        ...this.single('palavra', text),
        system: termSystemPrompt(text.language),
        prompt: termPrompt(text.language, term, sentence.text, at.start, at.end),
      },
      { key: termKey(sentence.text, at.start, at.end), sentence: sentence.text, term }
    )
    return { ...view, ...translation }
  }

  async sentence(
    user: Owner,
    textId: number,
    charStart: number,
    charEnd: number
  ): Promise<SentenceTranslationView> {
    const text = await this.findText(user, textId, charStart, charEnd)
    const sentence = this.sentenceOf(text, charStart, charEnd)
    const context = paragraphAround(text.body, sentence.start, sentence.end)

    const translation = await this.cachedOrNew(
      user,
      'frase',
      {
        ...this.single('frase', text),
        system: sentenceSystemPrompt(text.language),
        prompt: sentencePrompt(text.language, sentence.text, context),
      },
      { key: sentenceKey(sentence.text), sentence: sentence.text, term: null }
    )
    return { sentence, ...translation }
  }

  /*
   * ---------- o modo "com apoio" (VUL-48): a tradução embaixo de cada frase ----------
   * As frases saem do texto no servidor (textSentences, o mesmo corte do
   * sentenceAround), e cada uma usa o cache da tradução da frase do menu:
   * a frase que a pessoa já traduziu pelo menu não paga de novo, e vice-versa.
   */

  /** Todas as frases do texto, com o que já está traduzido. Não chama a IA. */
  async sentences(user: Owner, textId: number): Promise<SentenceTranslationsView> {
    const text = await Text.ownedBy(user).where('texts.id', textId).firstOrFail()
    const sentences = this.sentencesOf(text)
    const stored = await this.storedSentences(user, text, sentences)
    return {
      textId: text.id,
      sentences: sentences.map(({ start, end, key }) => ({
        start,
        end,
        translation: stored.get(key) ?? null,
      })),
      more: false,
    }
  }

  /**
   * As frases que tocam [charStart, charEnd) (a página aberta e a seguinte),
   * traduzidas: as que faltam vão para a IA numa chamada só, até o limite de
   * frases e de letras de uma chamada (`more`: ficaram frases para o próximo
   * pedido). Sem IA e com alguma frase por traduzir:
   * TranslationUnavailableException.
   */
  async translateSentences(
    user: Owner,
    textId: number,
    charStart: number,
    charEnd: number
  ): Promise<SentenceTranslationsView> {
    const text = await this.findText(user, textId, charStart, charEnd)
    const sentences = this.sentencesOf(text).filter(
      ({ start, end }) => end > charStart && start < charEnd
    )
    const stored = await this.storedSentences(user, text, sentences)

    // as que faltam, sem repetir a mesma frase, até caber numa chamada
    const missing = new Map<string, string>()
    for (const { key, sentence } of sentences) {
      if (!stored.has(key) && !missing.has(key)) missing.set(key, sentence)
    }
    const batch: { id: string; key: string; sentence: string }[] = []
    let chars = 0
    for (const [key, sentence] of missing) {
      if (batch.length >= MAX_BATCH_SENTENCES) break
      if (batch.length > 0 && chars + sentence.length > MAX_BATCH_CHARS) break
      batch.push({ id: `s${batch.length + 1}`, key, sentence })
      chars += sentence.length
    }

    if (batch.length > 0) {
      const ids = batch.map(({ id }) => id)
      const { value, key, model } = await this.generate(user, {
        purpose: BATCH_PURPOSE,
        items: batch.length,
        text,
        system: batchSystemPrompt(text.language),
        prompt: batchPrompt(
          text.language,
          batch.map(({ id, sentence }) => ({ id, sentence }))
        ),
        schema: BATCH_SCHEMA,
        parse: (json) => parseBatch(json, ids),
      })
      for (const item of batch) {
        const translation = value.get(item.id)
        if (translation === undefined) continue // a IA pulou esta: fica sem tradução
        stored.set(item.key, translation)
        await this.store(user, text, 'frase', {
          key: item.key,
          sentence: item.sentence,
          term: null,
          translation,
          provider: key.provider.name,
          model,
        })
      }
    }

    return {
      textId: text.id,
      sentences: sentences.map(({ start, end, key }) => ({
        start,
        end,
        translation: stored.get(key) ?? null,
      })),
      more: missing.size > batch.length,
    }
  }

  /** As frases do texto que dá para traduzir (até MAX_SENTENCE_CHARS), com a chave do cache. */
  private sentencesOf(text: Text) {
    return textSentences(getLanguageAdapter(text.language), text.body)
      .filter(({ start, end }) => end - start <= MAX_SENTENCE_CHARS)
      .map(({ start, end }) => {
        const sentence = text.body.slice(start, end)
        return { start, end, sentence, key: sentenceKey(sentence) }
      })
  }

  /** As traduções guardadas destas frases, pela chave do cache. */
  private async storedSentences(user: Owner, text: Text, sentences: { key: string }[]) {
    const keys = [...new Set(sentences.map(({ key }) => key))]
    const rows =
      keys.length === 0
        ? []
        : await ReaderTranslation.ownedBy(user)
            .where({ language: text.language, scope: 'frase' })
            .whereIn('cache_key', keys)
    return new Map(rows.map((row) => [row.cacheKey, row.translation]))
  }

  private async findText(user: Owner, textId: number, charStart: number, charEnd: number) {
    const text = await Text.ownedBy(user).where('texts.id', textId).firstOrFail()
    if (charEnd > text.body.length || charStart >= charEnd) {
      throw invalid('charEnd', 'range', 'Posição fora do texto')
    }
    return text
  }

  private sentenceOf(text: Text, start: number, end: number) {
    const sentence = sentenceAround(getLanguageAdapter(text.language), text.body, start, end)
    if (sentence.text.length === 0) throw invalid('charStart', 'words', 'Não há frase nesse trecho')
    if (sentence.text.length > MAX_SENTENCE_CHARS) {
      throw invalid(
        'charEnd',
        'length',
        `Frase longa demais para traduzir (máximo de ${MAX_SENTENCE_CHARS} letras)`
      )
    }
    return sentence
  }

  /** O pedido de uma palavra ou de uma frase (o esquema e a conferência de sempre). */
  private single(scope: TranslationScope, text: Text) {
    return {
      purpose: PURPOSE[scope],
      items: 1,
      text,
      schema: RESPONSE_SCHEMA,
      parse: (json: unknown) => parseTranslation(json, scope),
    }
  }

  /** A tradução guardada, ou uma nova da IA, que fica guardada. */
  private async cachedOrNew(
    user: Owner,
    scope: TranslationScope,
    request: Request<string>,
    entry: { key: string; sentence: string; term: string | null }
  ) {
    const { text } = request
    const stored = await ReaderTranslation.ownedBy(user)
      .where({ language: text.language, scope, cache_key: entry.key })
      .first()
    if (stored) return { translation: stored.translation, cached: true }

    const { value: translation, key, model } = await this.generate(user, request)
    await this.store(user, text, scope, {
      ...entry,
      translation,
      provider: key.provider.name,
      model,
    })
    return { translation, cached: false }
  }

  private async store(
    user: Owner,
    text: Text,
    scope: TranslationScope,
    entry: {
      key: string
      sentence: string
      term: string | null
      translation: string
      provider: string
      model: string
    }
  ) {
    try {
      await ReaderTranslation.create({
        userId: user.id,
        language: text.language,
        scope,
        cacheKey: entry.key,
        sentence: entry.sentence,
        term: entry.term,
        translation: entry.translation,
        provider: entry.provider,
        model: entry.model,
        createdAt: DateTime.fromJSDate(this.clock.now()),
      })
    } catch (error) {
      // dois pedidos iguais ao mesmo tempo: o primeiro que gravou fica
      if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error
    }
  }

  /**
   * Até duas respostas que contam; as chaves que falham (sem crédito,
   * recusada, provedor fora) passam a vez. As do app só entram fora do
   * limite de gasto.
   */
  private async generate<T>(user: Owner, request: Request<T>) {
    const keys = await this.aiKeys.keys(user)
    let blocked: TranslationErrorCode | null = null
    let tried = false
    let attempts = 0

    for (let k = 0; k < keys.length && attempts < 2;) {
      const key = keys[k]
      if (key.owner === 'app') {
        blocked ??= await this.aiKeys.appKeyBlocked(user)
        if (blocked) break // as do app vêm por último: nenhuma serve
      }

      tried = true
      const outcome = await this.call(user, request, key)
      if ('value' in outcome) return { value: outcome.value, key, model: outcome.model }
      if (outcome.next === 'key') k++
      else if (outcome.next === 'retry') attempts++
      else break
    }

    throw new TranslationUnavailableException(
      tried ? 'indisponivel' : (blocked ?? 'nao_configurado')
    )
  }

  private async call<T>(user: Owner, request: Request<T>, key: AiKey): Promise<Outcome<T>> {
    let response
    try {
      response = await key.provider.json({
        apiKey: key.apiKey,
        system: request.system,
        prompt: request.prompt,
        schema: request.schema,
        maxTokens: request.items > 1 ? 16000 : 4000,
      })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      const status: AiCallStatus =
        error.code === 'recusada' ? 'recusada' : error.code === 'invalida' ? 'invalida' : 'erro'
      await this.record(user, request, key, status, error.usage)
      logger.warn(
        {
          code: error.code,
          provider: key.provider.name,
          keyOwner: key.owner,
          purpose: request.purpose,
        },
        'tradução do leitor falhou'
      )
      if (error.code === 'invalida') return { next: 'retry' }
      if (error.code === 'recusada') return { next: 'stop' }
      return { next: 'key' }
    }

    const value = await request.parse(response.json)
    await this.record(user, request, key, value !== null ? 'ok' : 'invalida', response.usage)
    return value !== null ? { value, model: response.model } : { next: 'retry' }
  }

  private async record<T>(
    user: Owner,
    { purpose, items, text }: Request<T>,
    { provider, owner }: AiKey,
    status: AiCallStatus,
    usage: AiUsage
  ) {
    await AiCall.create({
      userId: user.id,
      language: text.language,
      textId: text.id,
      provider: provider.name,
      model: provider.model,
      purpose,
      keyOwner: owner,
      items,
      status,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: provider.costUsd(usage).toFixed(6),
      createdAt: DateTime.fromJSDate(this.clock.now()),
    })
  }
}
