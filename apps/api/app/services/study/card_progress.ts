import db from '@adonisjs/lucid/services/db'
import { FIRM_STABILITY_DAYS, type WordState } from '@prosa/shared'
import ReviewCard from '#models/review_card'
import type { Owner } from '#models/mixins/owned_by_user'
import { FSRS_STATE_REVIEW } from '#services/review/review_engine'

/** Como vão os cards das frases de um card do sentido (as notas não arquivadas). */
export interface CardProgress {
  /** Os lapses somados dos cards das frases. */
  lapses: number
  /** A tradução de alguma frase está firme (em revisão, estabilidade ≥ FIRM_STABILITY_DAYS). */
  firm: boolean
}

/** O progresso de cada card do sentido pedido; o card sem frase não aparece. */
export async function progressOf(user: Owner, cardIds: number[]) {
  const result = new Map<number, CardProgress>()
  if (cardIds.length === 0) return result

  const rows = await ReviewCard.ownedBy(user)
    .join('notes', 'notes.id', 'review_cards.note_id')
    .whereIn('notes.card_id', cardIds)
    .whereNull('notes.archived_at')
    .groupBy('notes.card_id')
    .select(
      'notes.card_id',
      db.raw('coalesce(sum(review_cards.lapses), 0)::int as lapses'),
      db.raw(
        "coalesce(bool_or(review_cards.kind = 'traduzir' and review_cards.state = ? and review_cards.stability >= ?), false) as firm",
        [FSRS_STATE_REVIEW, FIRM_STABILITY_DAYS]
      )
    )
    .pojo<{ card_id: number; lapses: number; firm: boolean }>()

  for (const row of rows) {
    result.set(row.card_id, { lapses: Number(row.lapses), firm: Boolean(row.firm) })
  }
  return result
}

/**
 * Como uma marca aparece no leitor, pelo card do sentido. Não há "dominada"
 * por palavra: o domínio é do sentido, nos cards das frases dele.
 * - sabida: a pessoa disse "já sei" neste sentido;
 * - trava: os cards das frases somam 2 lapses ou mais;
 * - alvo: a tradução de alguma frase está firme;
 * - user: tem card.
 */
export function wordState(card: { knownAt: unknown }, progress?: CardProgress): WordState {
  if (card.knownAt) return 'sabida'
  if ((progress?.lapses ?? 0) >= 2) return 'trava'
  if (progress?.firm) return 'alvo'
  return 'user'
}
