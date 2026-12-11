import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { SENTENCE_CHANGES, getLanguageAdapter, type LanguageCode } from '@prosa/shared'
import aiConfig from '#config/ai'
import AiCall, { type AiCallStatus } from '#models/ai_call'
import Note from '#models/note'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService, { type AiKey } from '#services/ai/ai_key_service'
import { AiError, type AiUsage } from '#services/ai/ai_provider'
import {
  RESPONSE_SCHEMA,
  checkNote,
  parseResponse,
  systemPrompt,
  userPrompt,
  type CheckedNote,
  type NoteInput,
} from '#services/ai/card_generation'
import Clock from '#services/clock'
import NoteService from '#services/study/note_service'
import { POSITION, changeInstruction, translateInstruction } from '#services/study/sentence_changes'

export interface GenerationSummary {
  ready: number
  failed: number
  calls: number
}

/**
 * Os cards da frase que a IA escreve (fora do core): o de traduzir e um por
 * mudança que cabe na frase. Junta as notas `gerando` do usuário e faz uma
 * chamada por lote, por idioma.
 *
 * A resposta é conferida (forma com VineJS; o resto em card_generation). A
 * nota que falhou é tentada mais uma vez; depois fica `sem_ia`, só com o
 * card de criar. Sem chave, sem crédito, com erro ou no limite de gasto,
 * nada trava: as notas ficam `sem_ia`.
 *
 * As chaves vêm na ordem do AiKeyService. Uma chave que falha (recusada,
 * sem crédito, provedor fora) passa a vez para a próxima, sem gastar a
 * tentativa. As do app respeitam o limite de gasto.
 */
@inject()
export default class CardGenerationService {
  constructor(
    private clock: Clock,
    private aiKeys: AiKeyService,
    private notes: NoteService
  ) {}

  async generatePending(user: Owner): Promise<GenerationSummary> {
    const summary: GenerationSummary = { ready: 0, failed: 0, calls: 0 }
    const pending = await Note.ownedBy(user)
      .where('status', 'gerando')
      .preload('card', (card) => card.preload('sense'))
      .orderBy('id')
    if (pending.length === 0) return summary

    const keys = await this.aiKeys.keys(user)
    let k = 0
    const languages = [...new Set(pending.map((note) => note.language))]
    for (const language of languages) {
      const ofLanguage = pending.filter((note) => note.language === language)
      const size = aiConfig.cards.maxNotesPerCall
      for (let i = 0; i < ofLanguage.length; i += size) {
        const batch = ofLanguage.slice(i, i + size)
        const inputs = new Map(batch.map((note) => [note.id, this.input(note)]))
        let todo = batch.map((note) => note.id)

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

          const round = todo.map((id) => inputs.get(id)!)
          const outcome = await this.call(user, language, round, key)
          summary.calls++
          if (outcome.nextKey) {
            k++
            continue
          }
          attempts++

          for (const [noteId, checked] of outcome.valid) {
            if (await this.apply(user, noteId, checked)) summary.ready++
          }
          todo = outcome.retry ? todo.filter((id) => !outcome.valid.has(id)) : []
          if (!outcome.retry) {
            await this.giveUp(
              user,
              round.map((input) => noteIdOf(input)).filter((id) => !outcome.valid.has(id)),
              summary
            )
          }
        }
        await this.giveUp(user, todo, summary)
      }
    }
    return summary
  }

  private input(note: Note): NoteInput {
    const sense = note.card.sense
    return {
      itemId: `n${note.id}`,
      term: note.term,
      senseEn: sense?.glossEn ?? null,
      sensePt: sense?.glossPt ?? null,
      sentence: note.sentence,
      changes: getLanguageAdapter(note.language).sentenceChanges,
    }
  }

  /**
   * Uma chamada para um lote. Devolve as notas que passaram, se vale tentar
   * de novo as outras (resposta inválida, sim; recusa, não) e se a chave
   * falhou (sem crédito, chave errada, provedor fora: a próxima chave).
   */
  private async call(
    user: Owner,
    language: LanguageCode,
    notes: NoteInput[],
    key: AiKey
  ): Promise<{ valid: Map<number, CheckedNote>; retry: boolean; nextKey: boolean }> {
    const valid = new Map<number, CheckedNote>()

    let response
    try {
      response = await key.provider.json({
        apiKey: key.apiKey,
        system: systemPrompt(language),
        prompt: userPrompt(language, notes),
        schema: RESPONSE_SCHEMA,
      })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      const status: AiCallStatus =
        error.code === 'recusada' ? 'recusada' : error.code === 'invalida' ? 'invalida' : 'erro'
      await this.record(user, language, key, notes.length, status, error.usage)
      logger.warn(
        { code: error.code, provider: key.provider.name, keyOwner: key.owner },
        'criação dos cards da frase falhou'
      )
      const nextKey = error.code !== 'invalida' && error.code !== 'recusada'
      return { valid, retry: error.code === 'invalida', nextKey }
    }

    const results = await parseResponse(response.json)
    if (!results) {
      await this.record(user, language, key, notes.length, 'invalida', response.usage)
      return { valid, retry: true, nextKey: false }
    }

    for (const input of notes) {
      // a IA respondeu mais de uma vez para a mesma nota: não dá para confiar
      const answers = results.filter((result) => result.item_id === input.itemId)
      if (answers.length !== 1) continue
      const checked = checkNote(answers[0], input)
      if (!checked.ok) {
        logger.info({ note: input.itemId, reason: checked.reason }, 'nota recusada')
        continue
      }
      if (checked.note.rejected.length > 0) {
        logger.info({ note: input.itemId, rejected: checked.note.rejected }, 'mudanças recusadas')
      }
      valid.set(noteIdOf(input), checked.note)
    }

    await this.record(
      user,
      language,
      key,
      notes.length,
      valid.size === notes.length ? 'ok' : 'invalida',
      response.usage
    )
    return { valid, retry: true, nextKey: false }
  }

  /**
   * Grava os cards da nota. Se a nota saiu ou já não espera a IA (foi
   * desmarcada no meio), nada muda.
   */
  private async apply(user: Owner, noteId: number, checked: CheckedNote) {
    return db.transaction(async (trx) => {
      const note = await Note.ownedBy(user, { client: trx })
        .where('notes.id', noteId)
        .forUpdate()
        .first()
      if (!note || note.status !== 'gerando') return false

      await this.notes.addCard(
        note,
        {
          kind: 'traduzir',
          change: null,
          position: POSITION.traduzir,
          instruction: translateInstruction(getLanguageAdapter(note.language).ptName),
          prompt: checked.translationPt,
          reference: note.sentence,
          grammarHint: checked.translationHint,
          termInReference: note.term,
        },
        trx
      )
      for (const { change, reference, termInReference, detail, hint } of checked.changes) {
        await this.notes.addCard(
          note,
          {
            kind: 'mudanca',
            change,
            position: POSITION.mudanca(SENTENCE_CHANGES.indexOf(change)),
            instruction: changeInstruction(change, detail),
            prompt: note.sentence,
            reference,
            grammarHint: hint,
            termInReference,
          },
          trx
        )
      }

      note.translationPt = checked.translationPt
      note.status = 'pronta'
      note.generationAttempts += 1
      await note.save()
      return true
    })
  }

  private async giveUp(user: Owner, noteIds: number[], summary: GenerationSummary) {
    if (noteIds.length === 0) return
    await Note.ownedBy(user)
      .whereIn('notes.id', noteIds)
      .where('status', 'gerando')
      .update({ status: 'sem_ia', generation_attempts: db.raw('generation_attempts + 1') })
    summary.failed += noteIds.length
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
      purpose: 'cards',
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

function noteIdOf(input: NoteInput) {
  return Number(input.itemId.slice(1))
}
