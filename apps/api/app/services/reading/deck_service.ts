import type { DeckCardView, DeckView, LanguageCode } from '@prosa/shared'
import Deck from '#models/deck'
import Occurrence from '#models/occurrence'
import type { Owner } from '#models/mixins/owned_by_user'
import ReviewCard from '#models/review_card'
import { progressOf, wordState } from '#services/study/card_progress'
import { notInLanguage, senseTexts, senseView } from '#services/reading/sense_view'

/**
 * A tela Baralhos: um baralho por texto. Os cards entram no baralho pelas
 * ocorrências marcadas naquele texto; cada card mostra o sentido e as
 * frases onde apareceu (em qualquer texto).
 */
export default class DeckService {
  async list(user: Owner, language: LanguageCode): Promise<DeckView[]> {
    const decks = await Deck.ownedBy(user)
      .where('decks.language', language)
      .whereNull('decks.archived_at')
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
    if (decks.length === 0) return []

    const inDecks = await Occurrence.ownedBy(user)
      .whereIn(
        'text_id',
        decks.map((deck) => deck.textId)
      )
      .select('card_id', 'text_id', 'char_start')
      // os cards na ordem em que aparecem no texto (e a tela não muda a ordem ao trocar o sentido)
      .orderBy('char_start')
      .orderBy('id')
    const cardIds = [...new Set(inDecks.map((occurrence) => occurrence.cardId))]

    // todas as ocorrências desses cards, inclusive em outros textos
    const occurrences = await Occurrence.ownedBy(user)
      .whereIn('card_id', cardIds)
      .preload('card', (card) => card.preload('lexeme').preload('sense'))
      .orderBy('created_at')
      .orderBy('id')

    // como vão as frases de cada card: a cor e quantos cards estão na revisão
    const progress = await progressOf(user, cardIds)
    const counts = await this.reviewCards(user, cardIds)

    const cards = new Map<number, DeckCardView>()
    for (const occurrence of occurrences) {
      const card = occurrence.card
      let view = cards.get(card.id)
      if (!view) {
        view = {
          card: {
            id: card.id,
            state: wordState(card, progress.get(card.id)),
            archived: card.archived,
            known: card.known,
            reviewCards: counts.get(card.id) ?? 0,
          },
          lexeme: { id: card.lexeme.id, term: card.lexeme.term, kind: card.lexeme.kind },
          sense: card.sense ? senseView(card.sense, card.language) : null,
          translation: card.sense
            ? (notInLanguage(senseTexts(card.sense), card.language)[0]?.text ?? null)
            : null,
          occurrences: [],
        }
        cards.set(card.id, view)
      }
      view.occurrences.push({
        id: occurrence.id,
        textId: occurrence.textId,
        sentence: occurrence.sentence,
        status: occurrence.status,
      })
    }

    return decks.map((deck) => {
      const ids = new Set(
        inDecks
          .filter((occurrence) => occurrence.textId === deck.textId)
          .map((occurrence) => occurrence.cardId)
      )
      return {
        id: deck.id,
        textId: deck.textId,
        name: deck.name,
        language: deck.language,
        cards: [...ids].map((id) => cards.get(id)!).filter(Boolean),
      }
    })
  }

  /** Quantos cards das frases (das notas não arquivadas) cada card do sentido tem. */
  private async reviewCards(user: Owner, cardIds: number[]) {
    const counts = new Map<number, number>()
    if (cardIds.length === 0) return counts
    const rows = await ReviewCard.ownedBy(user)
      .join('notes', 'notes.id', 'review_cards.note_id')
      .whereIn('notes.card_id', cardIds)
      .whereNull('notes.archived_at')
      // o primeiro contato (VUL-52) não é um card de revisão: vem uma vez e não volta
      .whereNot('review_cards.kind', 'apresentar')
      .groupBy('notes.card_id')
      .select('notes.card_id')
      .count('* as total')
      .pojo<{ card_id: number; total: string | number }>()
    for (const row of rows) counts.set(row.card_id, Number(row.total))
    return counts
  }
}
