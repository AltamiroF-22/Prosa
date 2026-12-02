import type { HttpContext } from '@adonisjs/core/http'
import DeckService from '#services/reading/deck_service'
import { listDecksValidator } from '#validators/reading'

export default class DecksController {
  /** GET /decks?language=: um baralho por texto, com os cards e o sentido de cada um. */
  async index({ auth, request }: HttpContext) {
    const { language } = await request.validateUsing(listDecksValidator)
    // lista simples: o serialize devolveria o array cru
    return { data: await new DeckService().list(auth.getUserOrFail(), language) }
  }
}
