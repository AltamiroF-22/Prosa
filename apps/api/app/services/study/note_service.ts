import { inject } from '@adonisjs/core'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import type { ReviewCardKind, SentenceChange } from '@prosa/shared'
import Attempt from '#models/attempt'
import type Card from '#models/card'
import Lexeme from '#models/lexeme'
import Note from '#models/note'
import Occurrence from '#models/occurrence'
import ReviewCard from '#models/review_card'
import type Sense from '#models/sense'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService from '#services/ai/ai_key_service'
import Clock from '#services/clock'
import { newCardState } from '#services/review/review_engine'
import { applyCardState } from '#services/study/card_state'
import {
  POSITION,
  PRESENT_INSTRUCTION,
  createInstruction,
  createPrompt,
} from '#services/study/sentence_changes'

export interface NewReviewCard {
  kind: ReviewCardKind
  change: SentenceChange | null
  position: number
  instruction: string
  prompt: string
  reference: string | null
  /** A pista de gramática (VUL-36), escrita pela IA com a referência. */
  grammarHint?: string | null
  /** A palavra do card como entra na referência ("went"). */
  termInReference?: string | null
}

/**
 * As notas: uma frase marcada num sentido (o card do sentido + a frase).
 * Cada nota vira vários cards da frase (ReviewCard), um por coisa a treinar.
 *
 * - A nota nasce quando a marca ganha o sentido (pela IA ou à mão), já com
 *   o card de criar e o do primeiro contato (VUL-52), que não precisam de
 *   IA. Se o primeiro contato aparece, quem decide é a fila (o andaime). Os outros (traduzir e as
 *   mudanças) a IA escreve depois, pela fila (CardQueue).
 * - A mesma frase no mesmo sentido é a mesma nota, em qualquer texto.
 * - A nota que fica sem marca: sem revisão é apagada; com revisão é
 *   arquivada (sai da fila e mantém o histórico).
 */
@inject()
export default class NoteService {
  constructor(
    private clock: Clock,
    private aiKeys: AiKeyService
  ) {}

  /**
   * A nota da frase neste sentido: a que já existe (desarquivada) ou uma
   * nova. A nova nasce `gerando` quando há IA (quem chama agenda a geração
   * depois da transação) ou `sem_ia` quando não há.
   */
  async ensure(
    user: Owner,
    data: { card: Card; sense: Sense; sentence: string; term: string; occurrenceId: number | null },
    trx: TransactionClientContract
  ): Promise<{ note: Note; created: boolean }> {
    const existing = await Note.ownedBy(user, { client: trx })
      .where('card_id', data.card.id)
      .where('sentence', data.sentence)
      .forUpdate()
      .first()
    if (existing) {
      existing.archivedAt = null
      existing.occurrenceId ??= data.occurrenceId
      await existing.save()
      return { note: existing, created: false }
    }

    const now = DateTime.fromJSDate(this.clock.now())
    const note = await Note.create(
      {
        userId: user.id,
        language: data.card.language,
        cardId: data.card.id,
        occurrenceId: data.occurrenceId,
        sentence: data.sentence,
        term: data.term,
        translationPt: null,
        status: (await this.aiKeys.available(user)) ? 'gerando' : 'sem_ia',
        generationAttempts: 0,
        startedAt: null,
        archivedAt: null,
        createdAt: now,
      },
      { client: trx }
    )

    const lexeme = await Lexeme.query({ client: trx }).where('id', data.card.lexemeId).firstOrFail()
    await this.addCard(
      note,
      {
        kind: 'apresentar',
        change: null,
        position: POSITION.apresentar,
        instruction: PRESENT_INSTRUCTION,
        prompt: data.sentence,
        reference: data.sentence,
      },
      trx
    )
    await this.addCard(
      note,
      {
        kind: 'criar',
        change: null,
        position: POSITION.criar,
        instruction: createInstruction(lexeme.kind),
        prompt: createPrompt(lexeme.term, data.sense.glossPt ?? data.sense.glossEn),
        reference: null,
      },
      trx
    )
    return { note, created: true }
  }

  /** Um card novo da nota, com o FSRS de card novo. */
  async addCard(note: Note, data: NewReviewCard, trx: TransactionClientContract) {
    const now = this.clock.now()
    const card = new ReviewCard()
    card.useTransaction(trx)
    card.userId = note.userId
    card.language = note.language
    card.noteId = note.id
    card.kind = data.kind
    card.change = data.change
    card.position = data.position
    card.instruction = data.instruction
    card.prompt = data.prompt
    card.reference = data.reference
    card.grammarHint = data.grammarHint ?? null
    card.termInReference = data.termInReference ?? null
    card.helpReveals = 0
    applyCardState(card, newCardState(now))
    card.createdAt = DateTime.fromJSDate(now)
    await card.save()
    return card
  }

  /**
   * A marca desta frase saiu do card do sentido (desmarcada ou levada para
   * outro sentido). Se outra marca do mesmo card tem a mesma frase, a nota
   * fica com ela; senão a nota sai: apagada sem revisão, arquivada com.
   */
  async release(user: Owner, cardId: number, sentence: string, trx: TransactionClientContract) {
    const note = await Note.ownedBy(user, { client: trx })
      .where('card_id', cardId)
      .where('sentence', sentence)
      .forUpdate()
      .first()
    if (!note) return

    const other = await Occurrence.ownedBy(user, { client: trx })
      .where('card_id', cardId)
      .where('sentence', sentence)
      .orderBy('id')
      .first()
    if (other) {
      note.occurrenceId = other.id
      await note.save()
      return
    }

    if (await this.reviewed(trx, { noteId: note.id })) {
      note.archivedAt = DateTime.fromJSDate(this.clock.now())
      await note.save()
    } else {
      await note.delete()
    }
  }

  /** Se algum card da frase (da nota, ou de alguma nota do card do sentido) já foi respondido. */
  async reviewed(trx: TransactionClientContract, where: { noteId: number } | { cardId: number }) {
    const query = Attempt.query({ client: trx }).join(
      'review_cards',
      'review_cards.id',
      'attempts.review_card_id'
    )
    if ('noteId' in where) query.where('review_cards.note_id', where.noteId)
    else
      query.join('notes', 'notes.id', 'review_cards.note_id').where('notes.card_id', where.cardId)
    return Boolean(await query.select('attempts.id').first())
  }
}
