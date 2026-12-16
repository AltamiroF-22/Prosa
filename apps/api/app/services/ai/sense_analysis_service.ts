import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import { DateTime } from 'luxon'
import aiConfig from '#config/ai'
import AiCall, { type AiCallStatus } from '#models/ai_call'
import Occurrence from '#models/occurrence'
import Sense from '#models/sense'
import Text from '#models/text'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService, { type AiKey } from '#services/ai/ai_key_service'
import { AiError, type AiUsage } from '#services/ai/ai_provider'
import {
  RESPONSE_SCHEMA,
  checkMark,
  paragraphAround,
  parseResponse,
  systemPrompt,
  userPrompt,
  type CheckedMark,
  type MarkInput,
} from '#services/ai/sense_analysis'
import Clock from '#services/clock'
import OccurrenceService from '#services/reading/occurrence_service'

export interface AnalysisSummary {
  resolved: number
  unanalyzed: number
  calls: number
}

/**
 * A análise de sentidos, fora do core. Junta as marcas `analisando` de um
 * texto e faz UMA chamada por lote: para cada marca, o parágrafo, a frase,
 * o trecho, os sentidos candidatos do dicionário e as leituras possíveis.
 *
 * A resposta é conferida (forma com VineJS; trecho, sentido e leitura pelo
 * servidor). O que falhou é tentado mais uma vez; depois fica
 * `sem_analise`, e o usuário escolhe. Sem chave, sem crédito, com erro ou
 * no limite de gasto, nada trava: as marcas ficam `sem_analise`.
 *
 * As chaves vêm na ordem do AiKeyService (as do usuário, a IA escolhida
 * primeiro; depois as do app). Uma chave que falha (recusada, sem crédito,
 * provedor fora) passa a vez para a próxima, sem gastar a tentativa. As do
 * app respeitam o limite de gasto; a do usuário, não.
 */
@inject()
export default class SenseAnalysisService {
  constructor(
    private clock: Clock,
    private aiKeys: AiKeyService,
    private occurrences: OccurrenceService
  ) {}

  async analyzeText(user: Owner, textId: number): Promise<AnalysisSummary> {
    const summary: AnalysisSummary = { resolved: 0, unanalyzed: 0, calls: 0 }
    const text = await Text.ownedBy(user).where('texts.id', textId).first()
    if (!text) return summary

    const pending = await Occurrence.ownedBy(user)
      .where('text_id', text.id)
      .where('status', 'analisando')
      .preload('card', (card) => card.preload('lexeme', (lexeme) => lexeme.preload('readings')))
      .orderBy('char_start')
    if (pending.length === 0) return summary

    const keys = await this.aiKeys.keys(user)
    if (keys.length === 0) {
      await this.giveUp(user, pending, summary)
      return summary
    }
    let k = 0

    const size = aiConfig.senses.maxMarksPerCall
    for (let i = 0; i < pending.length; i += size) {
      const batch = pending.slice(i, i + size)
      const inputs = await this.inputs(user, text, batch)
      let todo = batch.map((occurrence) => occurrence.id)

      // primeira tentativa e, para o que falhou, mais uma
      let attempts = 0
      while (attempts < 2 && todo.length > 0) {
        // as chaves do app no limite de gasto ficam de fora
        while (
          k < keys.length &&
          keys[k].owner === 'app' &&
          (await this.aiKeys.appKeyBlocked(user))
        ) {
          k++
        }
        const key = keys[k]
        if (!key) break

        const round = inputs.filter((input) => todo.includes(Number(input.markId.slice(1))))
        const outcome = await this.call(user, text, round, key)
        summary.calls++
        if (outcome.nextKey) {
          k++
          continue
        }
        attempts++

        for (const [occurrenceId, mark] of outcome.valid) {
          await this.apply(user, occurrenceId, mark)
          summary.resolved++
        }
        todo = outcome.retry ? todo.filter((id) => !outcome.valid.has(id)) : []
        if (!outcome.retry) {
          const failed = round
            .map((input) => Number(input.markId.slice(1)))
            .filter((id) => !outcome.valid.has(id))
          await this.giveUp(
            user,
            batch.filter((occurrence) => failed.includes(occurrence.id)),
            summary
          )
        }
      }

      await this.giveUp(
        user,
        batch.filter((occurrence) => todo.includes(occurrence.id)),
        summary
      )
    }

    return summary
  }

  private async inputs(user: Owner, text: Text, batch: Occurrence[]): Promise<MarkInput[]> {
    return Promise.all(
      batch.map(async (occurrence) => {
        const lexeme = occurrence.card.lexeme
        const senses = await Sense.visibleTo(user)
          .where('senses.lexeme_id', lexeme.id)
          .orderByRaw('senses.owner_user_id is null desc')
          .orderBy('position')
          .limit(aiConfig.senses.maxCandidates)
        return {
          markId: `m${occurrence.id}`,
          start: occurrence.charStart,
          end: occurrence.charEnd,
          markedText: text.body.slice(occurrence.charStart, occurrence.charEnd),
          sentence: occurrence.sentence,
          paragraph: paragraphAround(text.body, occurrence.charStart, occurrence.charEnd),
          candidates: senses.map((sense) => ({
            id: sense.id,
            reading: sense.reading,
            partOfSpeech: sense.partOfSpeech,
            glossEn: sense.glossEn,
            glossPt: sense.glossPt,
          })),
          readings: lexeme.readings.map((reading) => reading.reading),
        }
      })
    )
  }

  /**
   * Uma chamada para um lote. Devolve as marcas que passaram, se vale
   * tentar de novo as outras (resposta inválida, sim; recusa, não) e se a
   * chave falhou (sem crédito, chave errada, provedor fora: a próxima chave).
   */
  private async call(
    user: Owner,
    text: Text,
    marks: MarkInput[],
    key: AiKey
  ): Promise<{ valid: Map<number, CheckedMark>; retry: boolean; nextKey: boolean }> {
    const valid = new Map<number, CheckedMark>()

    let response
    try {
      response = await key.provider.json({
        apiKey: key.apiKey,
        system: systemPrompt(text.language),
        prompt: userPrompt(text.language, marks),
        schema: RESPONSE_SCHEMA,
      })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      const status: AiCallStatus =
        error.code === 'recusada' ? 'recusada' : error.code === 'invalida' ? 'invalida' : 'erro'
      await this.record(user, text, key, marks.length, status, error.usage)
      logger.warn(
        { code: error.code, provider: key.provider.name, keyOwner: key.owner, textId: text.id },
        'análise de sentidos falhou'
      )
      const nextKey = error.code !== 'invalida' && error.code !== 'recusada'
      return { valid, retry: error.code === 'invalida', nextKey }
    }

    const results = await parseResponse(response.json)
    if (!results) {
      await this.record(user, text, key, marks.length, 'invalida', response.usage)
      return { valid, retry: true, nextKey: false }
    }

    for (const input of marks) {
      // a IA respondeu mais de uma vez para a mesma marca: não dá para confiar
      const answers = results.filter((result) => result.mark_id === input.markId)
      if (answers.length !== 1) continue
      const checked = checkMark(answers[0], input, text.body)
      if (checked.ok) valid.set(Number(input.markId.slice(1)), checked.mark)
      else logger.info({ mark: input.markId, reason: checked.reason }, 'análise recusada')
    }

    await this.record(
      user,
      text,
      key,
      marks.length,
      valid.size === marks.length ? 'ok' : 'invalida',
      response.usage
    )
    return { valid, retry: true, nextKey: false }
  }

  private async apply(user: Owner, occurrenceId: number, mark: CheckedMark) {
    const occurrence = await this.occurrences.find(user, occurrenceId)
    const card = await occurrence.related('card').query().firstOrFail()

    const sense =
      'existingId' in mark.sense
        ? await Sense.visibleTo(user).where('senses.id', mark.sense.existingId).firstOrFail()
        : await this.ownSense(user, card.lexemeId, occurrence.language, mark)

    await this.occurrences.assign(user, occurrence.id, sense, 'ia', {
      reading: mark.reading,
      dictionaryForm: mark.dictionaryForm,
      explanationPt: mark.explanationPt,
      explanationEn: mark.explanationEn,
      register: mark.register,
      suggestedStart: mark.suggestion?.start ?? null,
      suggestedEnd: mark.suggestion?.end ?? null,
    })
  }

  /**
   * Sentido novo criado pela IA: é só deste usuário (até o admin
   * promover). O mesmo sentido não é criado duas vezes para ele.
   */
  private async ownSense(
    user: Owner,
    lexemeId: number,
    language: Occurrence['language'],
    mark: CheckedMark
  ) {
    const gloss = mark.sense as { glossEn: string; glossPt: string }
    const existing = await Sense.query()
      .where({ lexeme_id: lexemeId, owner_user_id: user.id })
      .whereRaw('lower(gloss_en) = ?', [gloss.glossEn.toLowerCase()])
      .first()
    if (existing) return existing

    return Sense.create({
      lexemeId,
      language,
      reading: mark.reading,
      partOfSpeech: null,
      glossEn: gloss.glossEn,
      glossPt: gloss.glossPt,
      glossPtSource: 'ia',
      source: 'ia',
      sourceRef: null,
      position: 10_000,
      ownerUserId: user.id,
    })
  }

  private async giveUp(user: Owner, occurrences: Occurrence[], summary: AnalysisSummary) {
    if (occurrences.length === 0) return
    await this.occurrences.markUnanalyzed(
      user,
      occurrences.map((occurrence) => occurrence.id)
    )
    await Occurrence.ownedBy(user)
      .whereIn(
        'occurrences.id',
        occurrences.map((occurrence) => occurrence.id)
      )
      .increment('analysis_attempts', 1)
    summary.unanalyzed += occurrences.length
  }

  private async record(
    user: Owner,
    text: Text,
    { provider, owner }: AiKey,
    items: number,
    status: AiCallStatus,
    usage: AiUsage
  ) {
    await AiCall.create({
      userId: user.id,
      language: text.language,
      textId: text.id,
      provider: provider.name,
      model: provider.model,
      purpose: 'sentidos',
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
