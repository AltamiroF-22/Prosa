import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import ReaderTranslationService from '#services/ai/reader_translation_service'
import ReadingDoubtService from '#services/reading/reading_doubt_service'
import ReadingService from '#services/reading/reading_service'
import {
  definitionValidator,
  markValidator,
  progressValidator,
  readingDoubtValidator,
  revealValidator,
  translationValidator,
} from '#validators/reading'

@inject()
export default class TextsController {
  constructor(
    private reading: ReadingService,
    private translations: ReaderTranslationService,
    private doubts: ReadingDoubtService
  ) {}

  /**
   * POST /texts/:id/word-translation: a palavra (ou o trecho) traduzida para
   * o português no sentido da frase, pela IA (ou do que já foi traduzido).
   * Sem IA: 429/503 com o motivo (TranslationUnavailable).
   */
  async translateWord({ auth, params, request }: HttpContext) {
    const { charStart, charEnd } = await request.validateUsing(translationValidator)
    const view = await this.translations.word(
      auth.getUserOrFail(),
      Number(params.id),
      charStart,
      charEnd
    )
    return { data: view }
  }

  /**
   * POST /texts/:id/translation: a frase em que o trecho aparece, traduzida
   * para o português pela IA (ou do que já foi traduzido). Sem IA: 429/503
   * com o motivo (TranslationUnavailable).
   */
  async translate({ auth, params, request }: HttpContext) {
    const { charStart, charEnd } = await request.validateUsing(translationValidator)
    const view = await this.translations.sentence(
      auth.getUserOrFail(),
      Number(params.id),
      charStart,
      charEnd
    )
    return { data: view }
  }

  /**
   * GET /texts/:id/sentence-translations: as frases do texto, com o que já
   * está traduzido, para o modo "com apoio" (VUL-48). Não chama a IA.
   */
  async sentences({ auth, params }: HttpContext) {
    const view = await this.translations.sentences(auth.getUserOrFail(), Number(params.id))
    return { data: view }
  }

  /**
   * POST /texts/:id/sentence-translations: traduz as frases do trecho (a
   * página aberta e a seguinte) que faltam, numa chamada só à IA. Não conta
   * como ajuda. Sem IA: 429/503 com o motivo (TranslationUnavailable).
   */
  async translateSentences({ auth, params, request }: HttpContext) {
    const { charStart, charEnd } = await request.validateUsing(translationValidator)
    const view = await this.translations.translateSentences(
      auth.getUserOrFail(),
      Number(params.id),
      charStart,
      charEnd
    )
    return { data: view }
  }

  /**
   * GET /texts/:id/definition?charStart=&charEnd=: as definições da palavra
   * (ou do trecho) no próprio idioma, com a classe gramatical. Só lê: não
   * cria card nem ocorrência e não conta como ajuda. Com `glance=true` (o
   * toque na palavra, VUL-47), traz também a leitura e o significado em
   * português do sentido mais comum, se o andaime estiver ligado.
   */
  async definition({ auth, params, request }: HttpContext) {
    const { charStart, charEnd, glance } = await request.validateUsing(definitionValidator)
    const view = await this.reading.definition(
      auth.getUserOrFail(),
      Number(params.id),
      charStart,
      charEnd,
      { glance: glance ?? false }
    )
    return { data: view }
  }

  /** GET /texts/:id: o texto com os tokens, as cores e as marcas. */
  async show({ auth, params, serialize }: HttpContext) {
    return serialize(await this.reading.show(auth.getUserOrFail(), Number(params.id)))
  }

  /**
   * POST /texts/:id/marks: marca uma palavra ou um trecho, para estudar ou,
   * com `known`, como "já sei" (neste sentido).
   */
  async mark({ auth, params, request, response, serialize }: HttpContext) {
    const { charStart, charEnd, known } = await request.validateUsing(markValidator)
    const { created, mark } = await this.reading.mark(
      auth.getUserOrFail(),
      Number(params.id),
      charStart,
      charEnd,
      { known: known ?? false }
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

  /**
   * POST /reading-doubts: a pessoa pediu a leitura de caracteres que o app
   * já escondia (o sinal de dúvida). Ela volta a aparecer por alguns dias.
   * Não conta como ajuda nem muda a data.
   */
  async doubt({ auth, request, response }: HttpContext) {
    const { language, characters } = await request.validateUsing(readingDoubtValidator)
    await this.doubts.doubt(auth.getUserOrFail(), language, characters)
    return response.noContent()
  }
}
