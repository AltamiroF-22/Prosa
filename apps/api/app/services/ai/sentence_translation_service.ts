import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import {
  getLanguageAdapter,
  sentenceAround,
  type SentenceTranslationView,
  type TranslationErrorCode,
} from '@prosa/shared'
import TranslationUnavailableException from '#exceptions/translation_unavailable_exception'
import AiCall, { type AiCallStatus } from '#models/ai_call'
import SentenceTranslation from '#models/sentence_translation'
import Text from '#models/text'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService, { type AiKey } from '#services/ai/ai_key_service'
import { AiError, type AiUsage } from '#services/ai/ai_provider'
import {
  MAX_SENTENCE_CHARS,
  RESPONSE_SCHEMA,
  paragraphAround,
  parseTranslation,
  sentenceHash,
  systemPrompt,
  userPrompt,
} from '#services/ai/sentence_translation'
import Clock from '#services/clock'

/** Código do Postgres para chave única repetida. */
const UNIQUE_VIOLATION = '23505'

const invalid = (field: string, rule: string, message: string) =>
  new errors.E_VALIDATION_ERROR([{ field, rule, message }])

/** O que uma chamada deu: a tradução, ou o que fazer em seguida. */
type Outcome = { translation: string; model: string } | { next: 'key' | 'retry' | 'stop' }

/**
 * Traduz para o português a frase em que um trecho do texto aparece (o
 * "Traduzir a frase" do menu do leitor). Só sob pedido.
 *
 * - A frase sai do texto no servidor (sentenceAround, com o locale do
 *   adapter); o parágrafo vai junto como contexto.
 * - A mesma frase, no mesmo idioma, já traduzida para o usuário volta do
 *   banco sem chamar a IA (de qualquer texto dele).
 * - A IA é a escolhida em Configurações, na ordem de AiKeyService.keys: as
 *   chaves do usuário e depois as do app, que respeitam os limites de
 *   gasto. Uma chave que falha passa a vez sem gastar a tentativa; uma
 *   resposta que não serve é tentada mais uma vez.
 * - Cada chamada entra em ai_calls com `purpose = 'traducao'`.
 * - Não conta como ajuda nos cards das palavras da frase (decisão da
 *   VUL-22): o leitor é exposição; a ajuda contada é a do painel da marca.
 *
 * Sem IA, nada trava: responde o motivo (TranslationUnavailableException).
 */
@inject()
export default class SentenceTranslationService {
  constructor(
    private clock: Clock,
    private aiKeys: AiKeyService
  ) {}

  async translate(
    user: Owner,
    textId: number,
    charStart: number,
    charEnd: number
  ): Promise<SentenceTranslationView> {
    const text = await Text.ownedBy(user).where('texts.id', textId).firstOrFail()
    if (charEnd > text.body.length || charStart >= charEnd) {
      throw invalid('charEnd', 'range', 'Posição fora do texto')
    }

    const adapter = getLanguageAdapter(text.language)
    const sentence = sentenceAround(adapter, text.body, charStart, charEnd)
    if (sentence.text.length === 0) throw invalid('charStart', 'words', 'Não há frase nesse trecho')
    if (sentence.text.length > MAX_SENTENCE_CHARS) {
      throw invalid(
        'charEnd',
        'length',
        `Frase longa demais para traduzir (máximo de ${MAX_SENTENCE_CHARS} letras)`
      )
    }

    const hash = sentenceHash(sentence.text)
    const stored = await SentenceTranslation.ownedBy(user)
      .where({ language: text.language, sentence_hash: hash })
      .first()
    if (stored) return { sentence, translation: stored.translation, cached: true }

    const context = paragraphAround(text.body, sentence.start, sentence.end)
    const { translation, key, model } = await this.generate(user, text, sentence.text, context)

    try {
      await SentenceTranslation.create({
        userId: user.id,
        language: text.language,
        sentenceHash: hash,
        sentence: sentence.text,
        translation,
        provider: key.provider.name,
        model,
        createdAt: DateTime.fromJSDate(this.clock.now()),
      })
    } catch (error) {
      // dois pedidos da mesma frase ao mesmo tempo: o primeiro que gravou fica
      if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error
    }
    return { sentence, translation, cached: false }
  }

  /**
   * Até duas respostas que contam; as chaves que falham (sem crédito,
   * recusada, provedor fora) passam a vez. As do app só entram fora do
   * limite de gasto.
   */
  private async generate(user: Owner, text: Text, sentence: string, context: string | null) {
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
      const outcome = await this.call(user, text, sentence, context, key)
      if ('translation' in outcome)
        return { translation: outcome.translation, key, model: outcome.model }
      if (outcome.next === 'key') k++
      else if (outcome.next === 'retry') attempts++
      else break
    }

    throw new TranslationUnavailableException(
      tried ? 'indisponivel' : (blocked ?? 'nao_configurado')
    )
  }

  private async call(
    user: Owner,
    text: Text,
    sentence: string,
    context: string | null,
    key: AiKey
  ): Promise<Outcome> {
    let response
    try {
      response = await key.provider.json({
        apiKey: key.apiKey,
        system: systemPrompt(text.language),
        prompt: userPrompt(text.language, sentence, context),
        schema: RESPONSE_SCHEMA,
        maxTokens: 4000,
      })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      const status: AiCallStatus =
        error.code === 'recusada' ? 'recusada' : error.code === 'invalida' ? 'invalida' : 'erro'
      await this.record(user, text, key, status, error.usage)
      logger.warn(
        { code: error.code, provider: key.provider.name, keyOwner: key.owner },
        'tradução da frase falhou'
      )
      if (error.code === 'invalida') return { next: 'retry' }
      if (error.code === 'recusada') return { next: 'stop' }
      return { next: 'key' }
    }

    const translation = await parseTranslation(response.json)
    await this.record(user, text, key, translation ? 'ok' : 'invalida', response.usage)
    return translation ? { translation, model: response.model } : { next: 'retry' }
  }

  private async record(
    user: Owner,
    text: Text,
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
      purpose: 'traducao',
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
