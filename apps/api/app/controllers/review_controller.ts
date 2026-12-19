import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import ReviewCorrectionService from '#services/ai/review_correction_service'
import ReviewTranslationService from '#services/ai/review_translation_service'
import ReviewCardService from '#services/study/review_card_service'
import ReviewService from '#services/study/review_service'
import { AttemptTransformer, ReviewCardTransformer } from '#transformers/card_transformer'
import {
  answerValidator,
  copyValidator,
  correctionValidator,
  reviewQueueValidator,
} from '#validators/review'

@inject()
export default class ReviewController {
  constructor(
    private review: ReviewService,
    private reviewCards: ReviewCardService,
    private corrections: ReviewCorrectionService,
    private translations: ReviewTranslationService
  ) {}

  /**
   * POST /review/cards/:id/translation: a palavra no sentido da frase e a
   * frase em português. Conta como ajuda. Sem IA: 429/503 (TranslationUnavailable).
   */
  async translate({ auth, params }: HttpContext) {
    return {
      data: await this.translations.translate(auth.getUserOrFail(), Number(params.id)),
    }
  }

  /**
   * POST /review/cards/:id/correction: corrige o que a pessoa escreveu. Igual
   * à referência, volta sem IA; o resto vai para a IA. Não grava a resposta.
   */
  async correct({ auth, params, request }: HttpContext) {
    const { typed } = await request.validateUsing(correctionValidator)
    return {
      data: await this.corrections.correct(auth.getUserOrFail(), Number(params.id), typed),
    }
  }

  /** GET /review?language=: a fila do dia, com os cards das frases, pronta para a tela. */
  async show({ auth, request }: HttpContext) {
    const { language } = await request.validateUsing(reviewQueueValidator)
    return { data: await this.review.queueView(auth.getUserOrFail(), language) }
  }

  /**
   * POST /review/cards/:id/copy: o primeiro contato com a frase (VUL-52),
   * copiada ou repetida em voz alta. Sem IA e sem FSRS.
   */
  async copy({ auth, params, request, response }: HttpContext) {
    const payload = await request.validateUsing(copyValidator)
    await this.reviewCards.copy(auth.getUserOrFail(), Number(params.id), payload)
    return response.noContent()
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
