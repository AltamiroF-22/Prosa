import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import CardService from '#services/study/card_service'
import OccurrenceService from '#services/reading/occurrence_service'
import CardTransformer from '#transformers/card_transformer'
import { createCardValidator } from '#validators/study'

@inject()
export default class CardsController {
  constructor(
    private cards: CardService,
    private occurrences: OccurrenceService
  ) {}

  /** POST /cards: cria um card do usuário logado a partir de um lexema. */
  async store({ auth, request, response, serialize }: HttpContext) {
    const payload = await request.validateUsing(createCardValidator)
    const card = await this.cards.create(auth.getUserOrFail(), payload)

    response.status(201)
    return serialize(CardTransformer.transform(card))
  }

  /** POST /cards/:id/archive: o card sai da fila e mantém o histórico. */
  async archive({ auth, params, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const card = await this.occurrences.archive(user, Number(params.id))
    return serialize(CardTransformer.transform(await this.cards.find(user, card.id)))
  }

  /** DELETE /cards/:id/known: "voltar a estudar" um sentido sabido (volta para a fila). */
  async forget({ auth, params, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const card = await this.occurrences.forgetCard(user, Number(params.id))
    return serialize(CardTransformer.transform(await this.cards.find(user, card.id)))
  }
}
