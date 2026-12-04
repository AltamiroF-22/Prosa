import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { LanguageCode, ReviewAnswer } from '@prosa/shared'
import Card from '#models/card'
import Attempt from '#models/attempt'
import Exercise from '#models/exercise'
import Lexeme from '#models/lexeme'
import Sense from '#models/sense'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import { newCardState, review } from '#services/review/review_engine'
import { applyCardState, toCardState } from '#services/study/card_state'

export interface CreateCardData {
  lexemeId: number
  /** O sentido do card; sem ele, o card é "sentido a definir". */
  senseId?: number | null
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

  /**
   * Um card por (usuário, sentido), e no máximo um "a definir" por palavra.
   * Lexema ou sentido de outro usuário é como se não existisse.
   */
  async create(user: Owner, { lexemeId, senseId, example }: CreateCardData): Promise<Card> {
    const lexeme = await Lexeme.visibleTo(user).where('lexemes.id', lexemeId).first()
    if (!lexeme) {
      throw invalid('lexemeId', 'exists', 'Palavra não encontrada no dicionário')
    }

    if (senseId) {
      const sense = await Sense.visibleTo(user)
        .where('senses.id', senseId)
        .where('senses.lexeme_id', lexeme.id)
        .first()
      if (!sense) throw invalid('senseId', 'exists', 'Sentido não encontrado nesta palavra')
      if (await Card.ownedBy(user).where('sense_id', sense.id).first()) {
        throw invalid('senseId', 'unique', 'Você já tem um card deste sentido')
      }
    } else if (await this.undefinedCard(user, lexeme.id)) {
      throw invalid(
        'lexemeId',
        'unique',
        'Você já tem um card desta palavra com o sentido a definir'
      )
    }

    const card = await this.build(user, {
      lexemeId: lexeme.id,
      language: lexeme.language,
      senseId: senseId ?? null,
      example: example ?? null,
    })
    return this.find(user, card.id)
  }

  /** O card "sentido a definir" do usuário para a palavra, se existe. */
  undefinedCard(user: Owner, lexemeId: number, trx?: TransactionClientContract) {
    return Card.ownedBy(user, { client: trx })
      .where('lexeme_id', lexemeId)
      .whereNull('sense_id')
      .first()
  }

  /** Grava um card novo, sem conferir nada: quem chama já conferiu. */
  async build(
    user: Owner,
    data: {
      lexemeId: number
      language: LanguageCode
      senseId: number | null
      example: string | null
    },
    trx?: TransactionClientContract
  ) {
    const now = this.clock.now()
    const card = new Card()
    if (trx) card.useTransaction(trx)
    card.userId = user.id
    card.lexemeId = data.lexemeId
    card.senseId = data.senseId
    card.language = data.language
    card.example = data.example
    card.helpReveals = 0
    applyCardState(card, newCardState(now))
    card.createdAt = DateTime.fromJSDate(now)
    await card.save()
    return card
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

      // a resposta gasta o exercício gerado para este degrau: a próxima
      // aparição pede outro
      await Exercise.ownedBy(user, { client: trx })
        .where('card_id', card.id)
        .where('step', before.step)
        .whereNull('used_at')
        .update({ used_at: now })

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
