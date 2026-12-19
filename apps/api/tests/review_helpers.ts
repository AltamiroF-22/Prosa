import type { ApiClient } from '@japa/api-client'
import type { LanguageCode, ReviewAnswer, ReviewItem } from '@prosa/shared'
import ReviewCard from '#models/review_card'
import type User from '#models/user'

/**
 * Os cards do sentido que estão na fila de revisão (cada item da fila é um
 * card da frase; aqui vale o card do sentido dele), sem repetir.
 */
export async function queueSenseCardIds(
  client: ApiClient,
  user: User,
  language: LanguageCode = 'en'
) {
  const response = await client.get('/review').qs({ language }).loginAs(user)
  const items = (response.body() as { data: { items: ReviewItem[] } }).data.items
  return [...new Set(items.map((item) => item.senseCardId))]
}

/** Responde o primeiro card da frase de um card do sentido; devolve o card da frase. */
export async function answerSenseCard(
  client: ApiClient,
  user: User,
  senseCardId: number,
  answer: ReviewAnswer = 'limpo'
) {
  const card = await ReviewCard.query()
    .join('notes', 'notes.id', 'review_cards.note_id')
    .where('notes.card_id', senseCardId)
    // o primeiro contato (VUL-52) não tem resposta do FSRS
    .whereNot('review_cards.kind', 'apresentar')
    .orderBy('review_cards.id')
    .select('review_cards.*')
    .firstOrFail()
  const response = await client
    .post(`/review/cards/${card.id}/answer`)
    .json({ answer })
    .loginAs(user)
  response.assertStatus(200)
  await card.refresh()
  return card
}
