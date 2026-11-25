import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import QueueService from '#services/study/queue_service'
import { QueueItemTransformer } from '#transformers/card_transformer'
import { queueValidator } from '#validators/study'

@inject()
export default class QueueController {
  constructor(private queue: QueueService) {}

  /** GET /queue?language=: a fila do dia do usuário logado. */
  async show({ auth, request, serialize }: HttpContext) {
    const { language } = await request.validateUsing(queueValidator)
    const today = await this.queue.today(auth.getUserOrFail(), language)

    return serialize({
      language: today.language,
      newPerDay: today.newPerDay,
      newRemaining: today.newRemaining,
      items: QueueItemTransformer.transform(today.items),
    })
  }
}
