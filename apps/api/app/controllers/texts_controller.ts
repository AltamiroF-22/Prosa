import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import ReadingService from '#services/reading/reading_service'
import { markValidator, progressValidator, revealValidator } from '#validators/reading'

@inject()
export default class TextsController {
  constructor(private reading: ReadingService) {}

  /** GET /texts/:id: o texto com os tokens, as cores e as marcas. */
  async show({ auth, params, serialize }: HttpContext) {
    return serialize(await this.reading.show(auth.getUserOrFail(), Number(params.id)))
  }

  /** POST /texts/:id/marks: marca uma palavra ou um trecho. */
  async mark({ auth, params, request, response, serialize }: HttpContext) {
    const { charStart, charEnd } = await request.validateUsing(markValidator)
    const { created, mark } = await this.reading.mark(
      auth.getUserOrFail(),
      Number(params.id),
      charStart,
      charEnd
    )

    response.status(created ? 201 : 200)
    return serialize(mark)
  }

  /** PATCH /texts/:id/progress: até onde se leu (só aumenta). */
  async progress({ auth, params, request, serialize }: HttpContext) {
    const { progress } = await request.validateUsing(progressValidator)
    return serialize(await this.reading.progress(auth.getUserOrFail(), Number(params.id), progress))
  }

  /** POST /cards/:id/reveal: ajuda sob pedido, contada no card. */
  async reveal({ auth, params, request, serialize }: HttpContext) {
    const { what, occurrenceId } = await request.validateUsing(revealValidator)
    return serialize(
      await this.reading.reveal(auth.getUserOrFail(), Number(params.id), what, occurrenceId)
    )
  }
}
