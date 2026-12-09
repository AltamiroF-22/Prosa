import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import ReviewCardService from '#services/study/review_card_service'
import ReviewService from '#services/study/review_service'
import { AttemptTransformer, ReviewCardTransformer } from '#transformers/card_transformer'
import { answerValidator, reviewQueueValidator } from '#validators/review'

@inject()
export default class ReviewController {
  constructor(
    private review: ReviewService,
    private reviewCards: ReviewCardService
  ) {}

  /** GET /review?language=: a fila do dia, com os cards das frases, pronta para a tela. */
  async show({ auth, request }: HttpContext) {
    const { language } = await request.validateUsing(reviewQueueValidator)
    return { data: await this.review.queueView(auth.getUserOrFail(), language) }
  }

  /** POST /review/cards/:id/answer: registra a resposta a um card da frase. */
  async answer({ auth, params, request, serialize }: HttpContext) {
    const payload = await request.validateUsing(answerValidator)
    const { card, attempt } = await this.reviewCards.answer(
      auth.getUserOrFail(),
      Number(params.id),
      payload
    )
    return serialize({
      card: ReviewCardTransformer.transform(card),
      attempt: AttemptTransformer.transform(attempt),
    })
  }
}
