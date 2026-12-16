import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import type { ReviewAnswer } from '@prosa/shared'
import Attempt from '#models/attempt'
import Note from '#models/note'
import ReviewCard from '#models/review_card'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import ReadingDoubtService from '#services/reading/reading_doubt_service'
import { review } from '#services/review/review_engine'
import { applyCardState, toCardState } from '#services/study/card_state'

export interface AnswerData {
  answer: ReviewAnswer
  typed?: string | null
  helpUsed?: boolean
  /** Até que dica a pessoa foi (0 a 3). Toda dica conta como ajuda. */
  hintsUsed?: number
  elapsedMs?: number | null
  /** A resposta que a correção sugeriu: só registro, a data vem de `answer`. */
  suggestedAnswer?: ReviewAnswer | null
  /**
   * A resposta foi falada: `typed` é a transcrição. Falar e escrever contam
   * igual na data (decisão da VUL-38); isto é só registro.
   */
  spoken?: boolean
}

/**
 * Responder um card da frase. Toda busca parte de ReviewCard.ownedBy(user):
 * o card de outro usuário não é achado (404).
 */
@inject()
export default class ReviewCardService {
  constructor(
    private clock: Clock,
    private doubts: ReadingDoubtService = new ReadingDoubtService(clock)
  ) {}

  /**
   * Registra a resposta: o motor calcula a nova data, e a tentativa guarda
   * o antes e o depois. A primeira resposta a um card da nota marca a frase
   * como começada (o limite de novas conta frases). A linha do card fica
   * travada durante a transação, para duas respostas simultâneas não se
   * pisarem.
   */
  async answer(user: Owner, cardId: number, data: AnswerData) {
    const now = this.clock.now()
    const hintsUsed = data.hintsUsed ?? 0
    const helpUsed = (data.helpUsed ?? false) || hintsUsed > 0

    const result = await db.transaction(async (trx) => {
      const card = await ReviewCard.ownedBy(user, { client: trx })
        .where('review_cards.id', cardId)
        .forUpdate()
        .firstOrFail()

      const before = toCardState(card)
      const outcome = review({ card: before, answer: data.answer, helpUsed, now })

      const attempt = new Attempt()
      attempt.useTransaction(trx)
      attempt.userId = user.id
      attempt.reviewCardId = card.id
      attempt.language = card.language
      attempt.answer = data.answer
      attempt.suggestedAnswer = data.suggestedAnswer ?? null
      attempt.typed = data.typed ?? null
      attempt.spoken = data.spoken ?? false
      attempt.helpUsed = helpUsed
      attempt.hintsUsed = hintsUsed
      attempt.stateBefore = before.state
      attempt.dueBefore = DateTime.fromJSDate(before.due)
      attempt.dueAfter = DateTime.fromJSDate(outcome.card.due)
      attempt.elapsedMs = data.elapsedMs ?? null
      attempt.createdAt = DateTime.fromJSDate(now)
      await attempt.save()

      applyCardState(card, outcome.card)
      if (helpUsed) card.helpReveals += 1
      await card.save()

      await Note.ownedBy(user, { client: trx })
        .where('notes.id', card.noteId)
        .whereNull('started_at')
        .update({ started_at: now })

      return { card, attempt }
    })

    // Uma revisão boa tira o sinal de dúvida do pinyin dos caracteres da palavra (VUL-46)
    if (data.answer === 'limpo' && !helpUsed) {
      const note = await Note.ownedBy(user).where('notes.id', result.card.noteId).first()
      if (note) await this.doubts.clearForCard(user, note.cardId)
    }
    return result
  }
}
