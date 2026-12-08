import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import OccurrenceService from '#services/reading/occurrence_service'
import ReadingService from '#services/reading/reading_service'
import { chooseSenseValidator, knownValidator } from '#validators/reading'

/** As marcas do leitor: abrir, desmarcar, escolher o sentido, aceitar a sugestão. */
@inject()
export default class OccurrencesController {
  constructor(
    private reading: ReadingService,
    private occurrences: OccurrenceService
  ) {}

  /** GET /occurrences/:id: o painel da marca (o front pergunta de novo enquanto ela está analisando). */
  async show({ auth, params, serialize }: HttpContext) {
    return serialize(await this.reading.markView(auth.getUserOrFail(), Number(params.id)))
  }

  /** DELETE /occurrences/:id: desmarcar (e desfazer uma marca recém-feita). */
  async destroy({ auth, params, serialize }: HttpContext) {
    return serialize(await this.occurrences.unmark(auth.getUserOrFail(), Number(params.id)))
  }

  /** GET /occurrences/:id/senses: os sentidos possíveis ("não é esse"). */
  async senses({ auth, params }: HttpContext) {
    // lista simples: o serialize devolveria o array cru
    return { data: await this.reading.senses(auth.getUserOrFail(), Number(params.id)) }
  }

  /** PUT /occurrences/:id/sense: a escolha do usuário, que vence a da IA. */
  async chooseSense({ auth, params, request, serialize }: HttpContext) {
    const { senseId } = await request.validateUsing(chooseSenseValidator)
    const user = auth.getUserOrFail()
    const occurrence = await this.occurrences.chooseSense(user, Number(params.id), senseId)
    return serialize(await this.reading.markView(user, occurrence.id))
  }

  /**
   * PUT /occurrences/:id/known: "já sei" (neste sentido) ou "voltar a
   * estudar". O que fica sabido é o sentido da marca, não a palavra solta.
   */
  async known({ auth, params, request, serialize }: HttpContext) {
    const { known } = await request.validateUsing(knownValidator)
    const user = auth.getUserOrFail()
    const occurrence = await this.occurrences.setKnown(user, Number(params.id), known)
    return serialize(await this.reading.markView(user, occurrence.id))
  }

  /** POST /occurrences/:id/suggestion: aceitar o trecho maior sugerido. */
  async acceptSuggestion({ auth, params, serialize }: HttpContext) {
    const { mark } = await this.reading.acceptSuggestion(auth.getUserOrFail(), Number(params.id))
    return serialize(mark)
  }
}
