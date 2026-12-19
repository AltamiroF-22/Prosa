import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import TipService from '#services/study/tip_service'
import { dismissTipsValidator } from '#validators/tips'

/** As dicas dos primeiros passos (VUL-51). */
@inject()
export default class TipsController {
  constructor(private tips: TipService) {}

  /** GET /tips: as que a pessoa já viu ou pulou. */
  async show({ auth }: HttpContext) {
    return { data: await this.tips.show(auth.getUserOrFail()) }
  }

  /** POST /tips/seen: dá dicas por vistas (não voltam mais). */
  async dismiss({ auth, request }: HttpContext) {
    const { tips } = await request.validateUsing(dismissTipsValidator)
    return { data: await this.tips.dismiss(auth.getUserOrFail(), tips) }
  }
}
