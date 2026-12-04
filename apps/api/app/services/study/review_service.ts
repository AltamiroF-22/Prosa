import { inject } from '@adonisjs/core'
import type { LanguageCode, ReviewItem, ReviewQueueView } from '@prosa/shared'
import Card from '#models/card'
import Deck from '#models/deck'
import Occurrence from '#models/occurrence'
import Sense from '#models/sense'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import { senseView } from '#services/reading/sense_view'
import { preview } from '#services/review/review_engine'
import { toCardState } from '#services/study/card_state'
import { findTerm, type ExerciseCard } from '#services/study/exercise_plan'
import QueueService from '#services/study/queue_service'

/** O que a revisão sabe de um card além do estado: de onde veio e em que sentido. */
export interface CardContext {
  card: Card
  /** O sentido do card; null = "sentido a definir". */
  sense: Sense | null
  /** A frase de origem: a da ocorrência mais recente, ou o exemplo do card. */
  sentence: string | null
  /** O trecho marcado como estava no texto ("Although", não "although"). */
  marked: string | null
  deck: string | null
  reading: string | null
}

const MINUTE = 60_000

/**
 * A tela Revisão: a fila do dia (QueueService) com o que cada card precisa
 * para aparecer — a frase de origem, o sentido, a leitura, o baralho e
 * quando ele volta com cada resposta. Tudo parte de `ownedBy(user)`.
 */
@inject()
export default class ReviewService {
  constructor(
    private clock: Clock,
    private queue: QueueService
  ) {}

  async queueView(user: Owner, language: LanguageCode): Promise<ReviewQueueView> {
    const today = await this.queue.today(user, language)
    const contexts = await this.contexts(
      user,
      today.items.map((item) => item.card)
    )
    const now = this.clock.now()

    return {
      language,
      items: today.items.map(({ reason, card }) => {
        const context = contexts.get(card.id)!
        return { reason, ...this.item(context, now) }
      }),
    }
  }

  /** Os cards pedidos, do usuário, com o contexto. Card de outro usuário não vem. */
  async cardsWithContext(user: Owner, cardIds: number[]) {
    if (cardIds.length === 0) return new Map<number, CardContext>()
    const cards = await Card.ownedBy(user)
      .whereIn('cards.id', cardIds)
      .preload('lexeme', (lexeme) =>
        lexeme.preload('readings', (readings) =>
          readings.orderBy('is_primary', 'desc').orderBy('id')
        )
      )
    return this.contexts(user, cards)
  }

  /** O card como o plano de exercícios o enxerga. */
  exerciseCard({ card, sentence, marked }: CardContext): ExerciseCard {
    return {
      step: card.step,
      reps: card.reps,
      language: card.language,
      // na frase, a palavra aparece como foi marcada
      term: marked && sentence && findTerm(sentence, marked) ? marked : card.lexeme.term,
      lexemeKind: card.lexeme.kind,
      sentence,
    }
  }

  private item(context: CardContext, now: Date): Omit<ReviewItem, 'reason'> {
    const { card } = context
    const dates = preview(toCardState(card), now)
    const minutes = (date: Date) =>
      Math.max(1, Math.round((date.getTime() - now.getTime()) / MINUTE))
    const term = this.exerciseCard(context).term
    const at = context.sentence ? findTerm(context.sentence, term) : null

    return {
      card: {
        id: card.id,
        step: card.step,
        state: card.state,
        reps: card.reps,
        lapses: card.lapses,
        helpReveals: card.helpReveals,
      },
      lexeme: { id: card.lexeme.id, term: card.lexeme.term, kind: card.lexeme.kind },
      sense: context.sense ? senseView(context.sense, card.language) : null,
      reading: context.reading,
      sentence: context.sentence
        ? { text: context.sentence, start: at?.start ?? -1, end: at?.end ?? -1 }
        : null,
      deck: context.deck,
      intervals: {
        limpo: minutes(dates.limpo),
        travei: minutes(dates.travei),
        nao_lembrei: minutes(dates.nao_lembrei),
      },
    }
  }

  /**
   * O contexto de cada card: a ocorrência mais recente (frase, trecho,
   * leitura escolhida), o baralho do texto dela e o sentido do card.
   */
  private async contexts(user: Owner, cards: Card[]) {
    const result = new Map<number, CardContext>()
    if (cards.length === 0) return result
    const ids = cards.map((card) => card.id)

    const senseIds = cards.map((card) => card.senseId).filter((id): id is number => id !== null)
    const senses =
      senseIds.length > 0 ? await Sense.visibleTo(user).whereIn('senses.id', senseIds) : []
    const senseById = new Map(senses.map((sense) => [sense.id, sense]))

    const occurrences = await Occurrence.ownedBy(user)
      .whereIn('occurrences.card_id', ids)
      .preload('text')
      .orderBy('occurrences.created_at', 'desc')
      .orderBy('occurrences.id', 'desc')
    const latest = new Map<number, Occurrence>()
    for (const occurrence of occurrences) {
      if (!latest.has(occurrence.cardId)) latest.set(occurrence.cardId, occurrence)
    }

    const textIds = [...new Set([...latest.values()].map((occurrence) => occurrence.textId))]
    const decks =
      textIds.length > 0 ? await Deck.ownedBy(user).whereIn('decks.text_id', textIds) : []
    const deckByText = new Map(decks.map((deck) => [deck.textId, deck.name]))

    for (const card of cards) {
      const occurrence = latest.get(card.id)
      const primary = card.lexeme.readings?.[0]?.reading ?? null
      const sense = card.senseId ? (senseById.get(card.senseId) ?? null) : null
      result.set(card.id, {
        card,
        sense,
        sentence: occurrence?.sentence ?? card.example ?? null,
        marked: occurrence
          ? occurrence.text.body.slice(occurrence.charStart, occurrence.charEnd)
          : null,
        deck: occurrence ? (deckByText.get(occurrence.textId) ?? null) : null,
        reading: occurrence?.reading ?? sense?.reading ?? primary,
      })
    }
    return result
  }
}
