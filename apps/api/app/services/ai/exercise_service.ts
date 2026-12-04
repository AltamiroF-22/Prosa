import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import { DateTime } from 'luxon'
import type { ExerciseView, LanguageCode } from '@prosa/shared'
import AiCall, { type AiCallStatus } from '#models/ai_call'
import Exercise from '#models/exercise'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService, { type AiKey } from '#services/ai/ai_key_service'
import { AiError, type AiUsage } from '#services/ai/ai_provider'
import {
  RESPONSE_SCHEMA,
  checkExercise,
  parseResponse,
  systemPrompt,
  userPrompt,
  type CheckedExercise,
  type ExerciseInput,
} from '#services/ai/exercise_generation'
import Clock from '#services/clock'
import { fallbackExercise, planExercise, type AiExerciseKind } from '#services/study/exercise_plan'
import ReviewService, { type CardContext } from '#services/study/review_service'

/** Como cada pedido à IA fica guardado (o degrau separa a origem da frase nova). */
const STORED_KIND: Record<AiExerciseKind, Exercise['kind']> = {
  traducao_origem: 'traducao',
  traducao: 'traducao',
  transformacao: 'transformacao',
  reescrita: 'transformacao',
}

/** Quantos cards a tela pede de uma vez. */
export const MAX_EXERCISE_CARDS = 10

interface Pending {
  context: CardContext
  kind: AiExerciseKind
  input: ExerciseInput
}

/**
 * O exercício de cada card, pelo degrau (ver exercise_plan). Os que a IA
 * escreve (tradução e transformação) vêm, nesta ordem:
 * 1. de um exercício já gerado para o card naquele degrau e ainda não usado;
 * 2. da IA, numa chamada só para todos os cards do pedido. O servidor
 *    confere cada frase; o que falhou é tentado mais uma vez;
 * 3. da frase de origem, sem IA (reescrever com uma mudança, ou ditado).
 *
 * Sem chave, sem crédito, com erro ou no limite de gasto, a revisão não
 * trava: cai no 3. A IA nunca decide o degrau nem a data.
 */
@inject()
export default class ExerciseService {
  constructor(
    private clock: Clock,
    private aiKeys: AiKeyService,
    private review: ReviewService
  ) {}

  async forCards(user: Owner, cardIds: number[]) {
    const contexts = await this.review.cardsWithContext(user, cardIds)
    const result = new Map<number, ExerciseView>()
    const pending: Pending[] = []

    for (const context of contexts.values()) {
      const plan = planExercise(this.review.exerciseCard(context))
      if ('exercise' in plan) {
        result.set(context.card.id, plan.exercise)
        continue
      }
      const stored = await this.stored(user, context, plan.ai)
      if (stored) {
        result.set(context.card.id, view(stored))
        continue
      }
      const card = this.review.exerciseCard(context)
      pending.push({
        context,
        kind: plan.ai,
        input: {
          itemId: `c${context.card.id}`,
          kind: plan.ai,
          term: card.term,
          senseEn: context.sense?.glossEn ?? null,
          sensePt: context.sense?.glossPt ?? null,
          sentence: card.sentence,
        },
      })
    }

    // uma chamada por idioma (o pedido costuma ser de um idioma só)
    const languages = [...new Set(pending.map((item) => item.context.card.language))]
    for (const language of languages) {
      const batch = pending.filter((item) => item.context.card.language === language)
      const generated = await this.generate(user, language, batch)
      for (const item of batch) {
        const exercise = generated.get(item.context.card.id)
        result.set(
          item.context.card.id,
          exercise
            ? view(await this.save(user, item.context, exercise))
            : fallbackExercise(this.review.exerciseCard(item.context))
        )
      }
    }

    // na ordem do pedido, só os cards do usuário
    return cardIds
      .filter((id) => result.has(id))
      .map((cardId) => ({ cardId, exercise: result.get(cardId)! }))
  }

  private stored(user: Owner, { card }: CardContext, kind: AiExerciseKind) {
    return Exercise.ownedBy(user)
      .where('card_id', card.id)
      .where('step', card.step)
      .where('kind', STORED_KIND[kind])
      .whereNull('used_at')
      .orderBy('id', 'asc')
      .first()
  }

  private save(user: Owner, { card }: CardContext, exercise: CheckedExercise) {
    return Exercise.create({
      userId: user.id,
      language: card.language,
      cardId: card.id,
      step: card.step,
      kind: exercise.kind,
      instruction: exercise.instruction,
      prompt: exercise.prompt,
      reference: exercise.reference,
      createdAt: DateTime.fromJSDate(this.clock.now()),
      usedAt: null,
    })
  }

  /**
   * Uma chamada para o lote; o que falhou, mais uma. Uma chave que falha
   * (sem crédito, recusada, provedor fora) passa a vez para a próxima sem
   * gastar a tentativa; as do app respeitam o limite de gasto.
   */
  private async generate(user: Owner, language: LanguageCode, batch: Pending[]) {
    const valid = new Map<number, CheckedExercise>()
    if (batch.length === 0) return valid
    const keys = await this.aiKeys.keys(user)
    let k = 0
    let todo = batch
    let attempts = 0

    while (attempts < 2 && todo.length > 0) {
      while (
        k < keys.length &&
        keys[k].owner === 'app' &&
        (await this.aiKeys.appKeyBlocked(user))
      ) {
        k++
      }
      const key = keys[k]
      if (!key) break

      const outcome = await this.call(user, language, todo, key)
      if (outcome.nextKey) {
        k++
        continue
      }
      attempts++
      for (const [cardId, exercise] of outcome.valid) valid.set(cardId, exercise)
      todo = outcome.retry ? todo.filter((item) => !valid.has(item.context.card.id)) : []
    }
    return valid
  }

  private async call(
    user: Owner,
    language: LanguageCode,
    batch: Pending[],
    key: AiKey
  ): Promise<{ valid: Map<number, CheckedExercise>; retry: boolean; nextKey: boolean }> {
    const valid = new Map<number, CheckedExercise>()
    const inputs = batch.map((item) => item.input)

    let response
    try {
      response = await key.provider.json({
        apiKey: key.apiKey,
        system: systemPrompt(language),
        prompt: userPrompt(language, inputs),
        schema: RESPONSE_SCHEMA,
      })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      const status: AiCallStatus =
        error.code === 'recusada' ? 'recusada' : error.code === 'invalida' ? 'invalida' : 'erro'
      await this.record(user, language, key, inputs.length, status, error.usage)
      logger.warn(
        { code: error.code, provider: key.provider.name, keyOwner: key.owner },
        'geração de exercícios falhou'
      )
      const nextKey = error.code !== 'invalida' && error.code !== 'recusada'
      return { valid, retry: error.code === 'invalida', nextKey }
    }

    const results = await parseResponse(response.json)
    if (!results) {
      await this.record(user, language, key, inputs.length, 'invalida', response.usage)
      return { valid, retry: true, nextKey: false }
    }

    for (const input of inputs) {
      const answers = results.filter((result) => result.item_id === input.itemId)
      if (answers.length !== 1) continue
      const checked = checkExercise(answers[0], input, language)
      if (checked.ok) valid.set(Number(input.itemId.slice(1)), checked.exercise)
      else logger.info({ item: input.itemId, reason: checked.reason }, 'exercício recusado')
    }

    await this.record(
      user,
      language,
      key,
      inputs.length,
      valid.size === inputs.length ? 'ok' : 'invalida',
      response.usage
    )
    return { valid, retry: true, nextKey: false }
  }

  private async record(
    user: Owner,
    language: LanguageCode,
    { provider, owner }: AiKey,
    items: number,
    status: AiCallStatus,
    usage: AiUsage
  ) {
    await AiCall.create({
      userId: user.id,
      language,
      textId: null,
      provider: provider.name,
      model: provider.model,
      purpose: 'exercicios',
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

function view(exercise: Exercise): ExerciseView {
  return {
    id: exercise.id,
    kind: exercise.kind,
    source: 'ia',
    instruction: exercise.instruction,
    prompt: exercise.prompt,
    audio: null,
    reference: exercise.reference,
    hideTerm: false,
  }
}
