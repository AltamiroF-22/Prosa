import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import type { ReviewAnswer } from '@prosa/shared'
import Card from '#models/card'
import Attempt from '#models/attempt'
import Lexeme from '#models/lexeme'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import { newCardState, review } from '#services/review/review_engine'
import { applyCardState, toCardState } from '#services/study/card_state'

export interface CreateCardData {
  lexemeId: number
  example?: string | null
}

export interface AnswerData {
  answer: ReviewAnswer
  typed?: string | null
  helpUsed?: boolean
  elapsedMs?: number | null
}

function invalid(field: string, rule: string, message: string) {
  return new errors.E_VALIDATION_ERROR([{ field, rule, message }])
}

/**
 * Criar e responder cards do usuário logado. Toda busca de card parte de
 * Card.ownedBy(user): o card de outro usuário simplesmente não é achado
 * (404), nem para ler nem para responder.
 */
@inject()
export default class CardService {
  constructor(private clock: Clock) {}

  async create(user: Owner, { lexemeId, example }: CreateCardData): Promise<Card> {
    // Lexema de outro usuário é como se não existisse
    const lexeme = await Lexeme.visibleTo(user).where('lexemes.id', lexemeId).first()
    if (!lexeme) {
      throw invalid('lexemeId', 'exists', 'Palavra não encontrada no dicionário')
    }

    const existing = await Card.ownedBy(user).where('lexeme_id', lexeme.id).first()
    if (existing) {
      throw invalid('lexemeId', 'unique', 'Você já tem um card desta palavra')
    }

    const now = this.clock.now()
    const card = new Card()
    card.userId = user.id
    card.lexemeId = lexeme.id
    card.language = lexeme.language
    card.example = example ?? null
    card.helpReveals = 0
    applyCardState(card, newCardState(now))
    card.createdAt = DateTime.fromJSDate(now)
    await card.save()

    return this.find(user, card.id)
  }

  /** Card do usuário, com o lexema, as leituras e os significados. */
  async find(user: Owner, cardId: number): Promise<Card> {
    return Card.ownedBy(user)
      .where('cards.id', cardId)
      .preload('lexeme', (lexeme) =>
        lexeme
          .preload('readings', (readings) => readings.orderBy('is_primary', 'desc').orderBy('id'))
          .preload('glosses', (glosses) => glosses.orderBy('id'))
      )
      .firstOrFail()
  }

  /**
   * Registra a resposta: o motor calcula o novo degrau e a nova data, a
   * tentativa guarda o antes e o depois. A linha do card fica travada
   * durante a transação, para duas respostas simultâneas não se pisarem.
   */
  async answer(user: Owner, cardId: number, data: AnswerData) {
    const now = this.clock.now()
    const helpUsed = data.helpUsed ?? false

    const attempt = await db.transaction(async (trx) => {
      const card = await Card.ownedBy(user, { client: trx })
        .where('cards.id', cardId)
        .forUpdate()
        .firstOrFail()

      const before = toCardState(card)
      const outcome = review({ card: before, answer: data.answer, helpUsed, now })

      const created = new Attempt()
      created.useTransaction(trx)
      created.userId = user.id
      created.cardId = card.id
      created.language = card.language
      created.answer = data.answer
      created.typed = data.typed ?? null
      created.helpUsed = helpUsed
      created.stateBefore = before.state
      created.stepBefore = before.step
      created.stepAfter = outcome.card.step
      created.dueBefore = DateTime.fromJSDate(before.due)
      created.dueAfter = DateTime.fromJSDate(outcome.card.due)
      created.elapsedMs = data.elapsedMs ?? null
      created.createdAt = DateTime.fromJSDate(now)
      await created.save()

      applyCardState(card, outcome.card)
      if (helpUsed) {
        card.helpReveals += 1
      }
      await card.save()

      return created
    })

    return { card: await this.find(user, cardId), attempt }
  }
}
