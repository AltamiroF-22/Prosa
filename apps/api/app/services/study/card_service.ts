import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { LanguageCode } from '@prosa/shared'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import Sense from '#models/sense'
import type { Owner } from '#models/mixins/owned_by_user'
import CardQueue from '#services/ai/card_queue'
import Clock from '#services/clock'
import NoteService from '#services/study/note_service'

export interface CreateCardData {
  lexemeId: number
  /** O sentido do card; sem ele, o card é "sentido a definir". */
  senseId?: number | null
  /** Uma frase com a palavra: com o sentido, ela vira uma nota (os cards da frase). */
  example?: string | null
}

function invalid(field: string, rule: string, message: string) {
  return new errors.E_VALIDATION_ERROR([{ field, rule, message }])
}

/**
 * Os cards do sentido do usuário logado: a palavra NUM SENTIDO, que o
 * leitor, o baralho e o "já sei" enxergam. A revisão é dos cards das frases
 * dele (NoteService). Toda busca parte de Card.ownedBy(user): o card de
 * outro usuário simplesmente não é achado (404).
 */
@inject()
export default class CardService {
  constructor(
    private clock: Clock,
    private notes: NoteService,
    private cardQueue: CardQueue
  ) {}

  /**
   * Um card por (usuário, sentido), e no máximo um "a definir" por palavra.
   * Lexema ou sentido de outro usuário é como se não existisse. Com o
   * sentido e uma frase, a frase vira uma nota, e a IA escreve os cards dela.
   */
  async create(user: Owner, { lexemeId, senseId, example }: CreateCardData): Promise<Card> {
    const lexeme = await Lexeme.visibleTo(user).where('lexemes.id', lexemeId).first()
    if (!lexeme) {
      throw invalid('lexemeId', 'exists', 'Palavra não encontrada no dicionário')
    }

    let sense: Sense | null = null
    if (senseId) {
      sense = await Sense.visibleTo(user)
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

    const { card, generating } = await db.transaction(async (trx) => {
      const built = await this.build(
        user,
        {
          lexemeId: lexeme.id,
          language: lexeme.language,
          senseId: sense?.id ?? null,
          example: example ?? null,
        },
        trx
      )
      if (!sense || !example) return { card: built, generating: false }
      const { note } = await this.notes.ensure(
        user,
        { card: built, sense, sentence: example, term: lexeme.term, occurrenceId: null },
        trx
      )
      return { card: built, generating: note.status === 'gerando' }
    })
    if (generating) this.cardQueue.schedule(user)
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
    const card = new Card()
    if (trx) card.useTransaction(trx)
    card.userId = user.id
    card.lexemeId = data.lexemeId
    card.senseId = data.senseId
    card.language = data.language
    card.example = data.example
    card.helpReveals = 0
    card.createdAt = DateTime.fromJSDate(this.clock.now())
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
}
