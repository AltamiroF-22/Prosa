import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import {
  getLanguageAdapter,
  sentenceAround,
  type SentenceTranslationView,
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
  MAX_SENTENCE_CHARS,
  MAX_TERM_CHARS,
  RESPONSE_SCHEMA,
  paragraphAround,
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

const invalid = (field: string, rule: string, message: string) =>
  new errors.E_VALIDATION_ERROR([{ field, rule, message }])

/** Um pedido à IA, já montado. */
interface Request {
  scope: TranslationScope
  text: Text
  system: string
  prompt: string
}

/** O que uma chamada deu: a tradução, ou o que fazer em seguida. */
type Outcome = { translation: string; model: string } | { next: 'key' | 'retry' | 'stop' }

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
      {
        scope: 'palavra',
        text,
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
      {
        scope: 'frase',
        text,
        system: sentenceSystemPrompt(text.language),
        prompt: sentencePrompt(text.language, sentence.text, context),
      },
      { key: sentenceKey(sentence.text), sentence: sentence.text, term: null }
    )
    return { sentence, ...translation }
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

  /** A tradução guardada, ou uma nova da IA, que fica guardada. */
  private async cachedOrNew(
    user: Owner,
    request: Request,
    entry: { key: string; sentence: string; term: string | null }
  ) {
    const { scope, text } = request
    const stored = await ReaderTranslation.ownedBy(user)
      .where({ language: text.language, scope, cache_key: entry.key })
      .first()
    if (stored) return { translation: stored.translation, cached: true }

    const { translation, key, model } = await this.generate(user, request)
    try {
      await ReaderTranslation.create({
        userId: user.id,
        language: text.language,
        scope,
        cacheKey: entry.key,
        sentence: entry.sentence,
        term: entry.term,
        translation,
        provider: key.provider.name,
        model,
        createdAt: DateTime.fromJSDate(this.clock.now()),
      })
    } catch (error) {
      // dois pedidos iguais ao mesmo tempo: o primeiro que gravou fica
      if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error
    }
    return { translation, cached: false }
  }

  /**
   * Até duas respostas que contam; as chaves que falham (sem crédito,
   * recusada, provedor fora) passam a vez. As do app só entram fora do
   * limite de gasto.
   */
  private async generate(user: Owner, request: Request) {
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
      if ('translation' in outcome) {
        return { translation: outcome.translation, key, model: outcome.model }
      }
      if (outcome.next === 'key') k++
      else if (outcome.next === 'retry') attempts++
      else break
    }

    throw new TranslationUnavailableException(
      tried ? 'indisponivel' : (blocked ?? 'nao_configurado')
    )
  }

  private async call(user: Owner, request: Request, key: AiKey): Promise<Outcome> {
    let response
    try {
      response = await key.provider.json({
        apiKey: key.apiKey,
        system: request.system,
        prompt: request.prompt,
        schema: RESPONSE_SCHEMA,
        maxTokens: 4000,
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
          scope: request.scope,
        },
        'tradução do leitor falhou'
      )
      if (error.code === 'invalida') return { next: 'retry' }
      if (error.code === 'recusada') return { next: 'stop' }
      return { next: 'key' }
    }

    const translation = await parseTranslation(response.json, request.scope)
    await this.record(user, request, key, translation ? 'ok' : 'invalida', response.usage)
    return translation ? { translation, model: response.model } : { next: 'retry' }
  }

  private async record(
    user: Owner,
    { scope, text }: Request,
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
      purpose: PURPOSE[scope],
      keyOwner: owner,
      items: 1,
      status,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: provider.costUsd(usage).toFixed(6),
      createdAt: DateTime.fromJSDate(this.clock.now()),
    })
  }
}
