import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import SourceService from '#services/reading/source_service'
import { createSourceValidator, listSourcesValidator } from '#validators/reading'

@inject()
export default class SourcesController {
  constructor(private sources: SourceService) {}

  /** GET /sources?language=: as fontes do usuário no idioma. */
  async index({ auth, request }: HttpContext) {
    const { language } = await request.validateUsing(listSourcesValidator)
    // serialize não embrulha array comum em "data"; o embrulho vai à mão
    return { data: await this.sources.list(auth.getUserOrFail(), language) }
  }

  /** POST /sources: cola um texto (fonte + texto + baralho). */
  async store({ auth, request, response, serialize }: HttpContext) {
    const payload = await request.validateUsing(createSourceValidator)
    const source = await this.sources.create(auth.getUserOrFail(), payload)

    response.status(201)
    return serialize(source)
  }
}
