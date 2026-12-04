import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import type { ReviewExercises } from '@prosa/shared'
import ExerciseService from '#services/ai/exercise_service'
import ReviewService from '#services/study/review_service'
import { reviewExercisesValidator, reviewQueueValidator } from '#validators/review'

@inject()
export default class ReviewController {
  constructor(
    private review: ReviewService,
    private exerciseService: ExerciseService
  ) {}

  /** GET /review?language=: a fila do dia, pronta para a tela Revisão. */
  async show({ auth, request }: HttpContext) {
    const { language } = await request.validateUsing(reviewQueueValidator)
    return { data: await this.review.queueView(auth.getUserOrFail(), language) }
  }

  /** POST /review/exercises: o exercício de cada card pedido (só os do usuário). */
  async exercises({ auth, request }: HttpContext) {
    const { cardIds } = await request.validateUsing(reviewExercisesValidator)
    const exercises = await this.exerciseService.forCards(auth.getUserOrFail(), cardIds)
    return { data: { exercises } satisfies ReviewExercises }
  }
}
