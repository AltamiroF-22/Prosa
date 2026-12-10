import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import { DateTime } from 'luxon'
import { exactAnswer, type ReviewCorrectionView, type TranslationErrorCode } from '@prosa/shared'
import CorrectionUnavailableException from '#exceptions/correction_unavailable_exception'
import AiCall, { type AiCallStatus } from '#models/ai_call'
import ReviewCard from '#models/review_card'
import Sense from '#models/sense'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService, { type AiKey } from '#services/ai/ai_key_service'
import { AiError, type AiUsage } from '#services/ai/ai_provider'
import {
  CORRECTION_SCHEMA,
  correctionPrompt,
  correctionSystemPrompt,
  parseCorrection,
  type Correction,
  type CorrectionInput,
} from '#services/ai/review_correction'
import Clock from '#services/clock'

/** O que uma chamada deu: a correção, ou o que fazer em seguida. */
type Outcome = { correction: Correction } | { next: 'key' | 'retry' | 'stop' }

/**
 * A correção do que a pessoa escreveu num card da revisão (fora do core: o
 * motor não sabe que ela existe).
 *
 * - Igual à referência (`exactAnswer`: só sem espaços nas pontas e sem
 *   maiúsculas), volta certa sem chamar a IA;
 * - o resto (inclusive o criar, que não tem referência) vai para a IA, que
 *   corrige com o mínimo de mudanças e explica em português;
 * - a IA é a escolhida em Configurações, na ordem de AiKeyService.keys,
 *   com os limites de gasto da chave do app; cada chamada entra em
 *   ai_calls (`correcao`);
 * - a correção só aponta: não conta como ajuda, não muda a resposta nem a
 *   data. Quem diz como saiu é a pessoa.
 *
 * O card de outro usuário não é achado (404).
 */
@inject()
export default class ReviewCorrectionService {
  constructor(
    private clock: Clock,
    private aiKeys: AiKeyService
  ) {}

  async correct(user: Owner, reviewCardId: number, typed: string): Promise<ReviewCorrectionView> {
    const card = await ReviewCard.ownedBy(user)
      .where('review_cards.id', reviewCardId)
      .preload('note', (note) => note.preload('card'))
      .firstOrFail()

    if (exactAnswer(card.reference, typed)) {
      return {
        exact: true,
        correct: true,
        corrected: typed,
        mistakes: [],
        tip: '',
        suggested: 'limpo',
      }
    }

    const senseId = card.note.card.senseId
    const sense = senseId ? await Sense.visibleTo(user).where('senses.id', senseId).first() : null
    const input: CorrectionInput = {
      kind: card.kind,
      instruction: card.instruction,
      prompt: card.prompt,
      reference: card.reference,
      term: card.note.term,
      sense: [sense?.glossEn, sense?.glossPt].filter(Boolean).join(' / ') || null,
      typed,
    }
    const correction = await this.generate(user, card, input)
    return { exact: false, ...correction }
  }

  /**
   * Até duas respostas que contam; as chaves que falham (sem crédito,
   * recusada, provedor fora) passam a vez. As do app só entram fora do
   * limite de gasto.
   */
  private async generate(user: Owner, card: ReviewCard, input: CorrectionInput) {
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
      const outcome = await this.call(user, card, input, key)
      if ('correction' in outcome) return outcome.correction
      if (outcome.next === 'key') k++
      else if (outcome.next === 'retry') attempts++
      else break
    }

    throw new CorrectionUnavailableException(
      tried ? 'indisponivel' : (blocked ?? 'nao_configurado')
    )
  }

  private async call(
    user: Owner,
    card: ReviewCard,
    input: CorrectionInput,
    key: AiKey
  ): Promise<Outcome> {
    let response
    try {
      response = await key.provider.json({
        apiKey: key.apiKey,
        system: correctionSystemPrompt(card.language),
        prompt: correctionPrompt(card.language, input),
        schema: CORRECTION_SCHEMA,
        maxTokens: 4000,
      })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      const status: AiCallStatus =
        error.code === 'recusada' ? 'recusada' : error.code === 'invalida' ? 'invalida' : 'erro'
      await this.record(user, card, key, status, error.usage)
      logger.warn(
        { code: error.code, provider: key.provider.name, keyOwner: key.owner },
        'correção da revisão falhou'
      )
      if (error.code === 'invalida') return { next: 'retry' }
      if (error.code === 'recusada') return { next: 'stop' }
      return { next: 'key' }
    }

    const correction = await parseCorrection(response.json, input.typed)
    await this.record(user, card, key, correction ? 'ok' : 'invalida', response.usage)
    return correction ? { correction } : { next: 'retry' }
  }

  private async record(
    user: Owner,
    card: ReviewCard,
    { provider, owner }: AiKey,
    status: AiCallStatus,
    usage: AiUsage
  ) {
    await AiCall.create({
      userId: user.id,
      language: card.language,
      textId: null,
      provider: provider.name,
      model: provider.model,
      purpose: 'correcao',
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
