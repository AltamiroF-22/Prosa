import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import SourceService from '#services/reading/source_service'
import TextWritingService from '#services/ai/text_writing_service'
import {
  createSourceValidator,
  listSourcesValidator,
  sourceDifficultyValidator,
  writeTextValidator,
} from '#validators/reading'

@inject()
export default class SourcesController {
  constructor(
    private sources: SourceService,
    private writing: TextWritingService
  ) {}

  /** GET /sources?language=: as fontes do usuário no idioma. */
  async index({ auth, request }: HttpContext) {
    const { language } = await request.validateUsing(listSourcesValidator)
    // serialize não embrulha array comum em "data"; o embrulho vai à mão
    return { data: await this.sources.list(auth.getUserOrFail(), language) }
  }

  /**
   * POST /sources/difficulty: a dificuldade do texto colado, antes de salvar
   * (VUL-49). Só um aviso: não grava nada.
   */
  async difficulty({ auth, request }: HttpContext) {
    const { language, body } = await request.validateUsing(sourceDifficultyValidator)
    return { data: await this.sources.difficulty(auth.getUserOrFail(), language, body) }
  }

  /**
   * POST /sources/write: a IA escreve um texto no nível da pessoa, conferido
   * pelo servidor, que vira uma fonte comum (VUL-50).
   */
  async write({ auth, request, response, serialize }: HttpContext) {
    const payload = await request.validateUsing(writeTextValidator)
    const source = await this.writing.write(auth.getUserOrFail(), payload)

    response.status(201)
    return serialize(source)
  }

  /** POST /sources: cola um texto (fonte + texto + baralho). */
  async store({ auth, request, response, serialize }: HttpContext) {
    const payload = await request.validateUsing(createSourceValidator)
    const source = await this.sources.create(auth.getUserOrFail(), payload)

    response.status(201)
    return serialize(source)
  }
}
