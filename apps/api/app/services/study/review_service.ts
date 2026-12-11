import { inject } from '@adonisjs/core'
import {
  getLanguageAdapter,
  type LanguageCode,
  type ReviewItem,
  type ReviewQueueView,
} from '@prosa/shared'
import Card from '#models/card'
import Deck from '#models/deck'
import Note from '#models/note'
import Occurrence from '#models/occurrence'
import type ReviewCard from '#models/review_card'
import Sense from '#models/sense'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import { senseView } from '#services/reading/sense_view'
import { preview } from '#services/review/review_engine'
import { toCardState } from '#services/study/card_state'
import { findTerm } from '#services/study/find_term'
import QueueService from '#services/study/queue_service'
import { reviewHints } from '#services/study/review_hints'

/** O que a tela precisa de uma nota além dos cards dela. */
interface NoteContext {
  note: Note
  card: Card
  sense: Sense | null
  deck: string | null
  reading: string | null
}

const MINUTE = 60_000

/**
 * A tela Revisão: a fila do dia (QueueService) com o que cada card da
 * frase precisa para aparecer — o enunciado e a referência (guardados ao
 * criar o card), a frase de origem, o sentido, a leitura, o baralho e
 * quando ele volta com cada resposta. Tudo parte de `ownedBy(user)`. A
 * revisão não chama a IA.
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
      today.items.map((item) => item.card.noteId)
    )
    const now = this.clock.now()

    return {
      language,
      newPerDay: today.newPerDay,
      newRemaining: today.newRemaining,
      items: today.items.map(({ reason, card }) => ({
        reason,
        ...this.item(card, contexts.get(card.noteId)!, now),
      })),
    }
  }

  private item(card: ReviewCard, context: NoteContext, now: Date): Omit<ReviewItem, 'reason'> {
    const { note, card: senseCard } = context
    const dates = preview(toCardState(card), now)
    const minutes = (date: Date) =>
      Math.max(1, Math.round((date.getTime() - now.getTime()) / MINUTE))
    const at = findTerm(note.sentence, note.term)

    return {
      card: {
        id: card.id,
        kind: card.kind,
        change: card.change,
        state: card.state,
        reps: card.reps,
        lapses: card.lapses,
        helpReveals: card.helpReveals,
      },
      senseCardId: senseCard.id,
      exercise: {
        instruction: card.instruction,
        prompt: card.prompt,
        reference: card.reference,
        hints: reviewHints(
          {
            kind: card.kind,
            reference: card.reference,
            grammarHint: card.grammarHint,
            termInReference: card.termInReference,
            noteTerm: note.term,
          },
          getLanguageAdapter(card.language)
        ),
      },
      lexeme: {
        id: senseCard.lexeme.id,
        term: senseCard.lexeme.term,
        kind: senseCard.lexeme.kind,
      },
      sense: context.sense ? senseView(context.sense, senseCard.language) : null,
      reading: context.reading,
      sentence: { text: note.sentence, start: at?.start ?? -1, end: at?.end ?? -1 },
      deck: context.deck,
      intervals: {
        limpo: minutes(dates.limpo),
        travei: minutes(dates.travei),
        nao_lembrei: minutes(dates.nao_lembrei),
      },
    }
  }

  /**
   * O contexto de cada nota: o card do sentido (com a palavra), o sentido,
   * a marca de onde a frase veio (a leitura escolhida e o baralho do texto).
   */
  private async contexts(user: Owner, noteIds: number[]) {
    const result = new Map<number, NoteContext>()
    const ids = [...new Set(noteIds)]
    if (ids.length === 0) return result

    const notes = await Note.ownedBy(user)
      .whereIn('notes.id', ids)
      .preload('card', (card) =>
        card.preload('lexeme', (lexeme) =>
          lexeme.preload('readings', (readings) =>
            readings.orderBy('is_primary', 'desc').orderBy('id')
          )
        )
      )

    const senseIds = notes
      .map((note) => note.card.senseId)
      .filter((id): id is number => id !== null)
    const senses =
      senseIds.length > 0 ? await Sense.visibleTo(user).whereIn('senses.id', senseIds) : []
    const senseById = new Map(senses.map((sense) => [sense.id, sense]))

    const occurrenceIds = notes
      .map((note) => note.occurrenceId)
      .filter((id): id is number => id !== null)
    const occurrences =
      occurrenceIds.length > 0
        ? await Occurrence.ownedBy(user).whereIn('occurrences.id', occurrenceIds)
        : []
    const occurrenceById = new Map(occurrences.map((occurrence) => [occurrence.id, occurrence]))

    const textIds = [...new Set(occurrences.map((occurrence) => occurrence.textId))]
    const decks =
      textIds.length > 0 ? await Deck.ownedBy(user).whereIn('decks.text_id', textIds) : []
    const deckByText = new Map(decks.map((deck) => [deck.textId, deck.name]))

    for (const note of notes) {
      const card = note.card
      const occurrence = note.occurrenceId ? occurrenceById.get(note.occurrenceId) : undefined
      const sense = card.senseId ? (senseById.get(card.senseId) ?? null) : null
      result.set(note.id, {
        note,
        card,
        sense,
        deck: occurrence ? (deckByText.get(occurrence.textId) ?? null) : null,
        reading:
          occurrence?.reading ?? sense?.reading ?? card.lexeme.readings?.[0]?.reading ?? null,
      })
    }
    return result
  }
}
