import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import type { LanguageCode, SourceKind } from '@prosa/shared'
import Source from '#models/source'
import Text from '#models/text'
import Deck from '#models/deck'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import TextAnalyzer from '#services/reading/text_analyzer'

export interface CreateSourceData {
  language: LanguageCode
  title: string
  kind: SourceKind
  url?: string | null
  author?: string | null
  /** O texto exatamente como foi colado. */
  body: string
}

export interface SourceListItem {
  id: number
  title: string
  kind: SourceKind
  url: string | null
  author: string | null
  createdAt: string
  textId: number
  wordCount: number
  coverage: number
  progress: number
}

/**
 * Fontes do usuário. Colar um texto cria, de uma vez, a fonte, o texto
 * (guardado como veio) e o baralho daquele texto.
 */
@inject()
export default class SourceService {
  constructor(
    private clock: Clock,
    private analyzer: TextAnalyzer
  ) {}

  async create(user: Owner, data: CreateSourceData): Promise<SourceListItem> {
    const analysis = await this.analyzer.analyze(user, data.language, data.body)
    if (analysis.wordCount === 0) {
      throw new errors.E_VALIDATION_ERROR([
        { field: 'body', rule: 'words', message: 'O texto não tem nenhuma palavra para ler' },
      ])
    }

    const now = DateTime.fromJSDate(this.clock.now())

    const { source, text } = await db.transaction(async (trx) => {
      const created = new Source().useTransaction(trx)
      created.merge({
        userId: user.id,
        language: data.language,
        title: data.title,
        kind: data.kind,
        url: data.url ?? null,
        author: data.author ?? null,
        createdAt: now,
      })
      await created.save()

      const createdText = new Text().useTransaction(trx)
      createdText.merge({
        userId: user.id,
        sourceId: created.id,
        language: data.language,
        body: data.body,
        wordCount: analysis.wordCount,
        coverage: analysis.coverage,
        progress: 0,
        createdAt: now,
      })
      await createdText.save()

      const deck = new Deck().useTransaction(trx)
      deck.merge({
        userId: user.id,
        textId: createdText.id,
        language: data.language,
        name: data.title,
        createdAt: now,
      })
      await deck.save()

      return { source: created, text: createdText }
    })

    return this.toListItem(source, text)
  }

  /** Fontes do usuário num idioma, das mais novas para as mais antigas. */
  async list(user: Owner, language: LanguageCode): Promise<SourceListItem[]> {
    const sources = await Source.ownedBy(user)
      .where('sources.language', language)
      .preload('texts', (texts) => texts.orderBy('id'))
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')

    return sources.flatMap((source) =>
      source.texts.slice(0, 1).map((text) => this.toListItem(source, text))
    )
  }

  private toListItem(source: Source, text: Text): SourceListItem {
    return {
      id: source.id,
      title: source.title,
      kind: source.kind,
      url: source.url,
      author: source.author,
      createdAt: source.createdAt.toISO()!,
      textId: text.id,
      wordCount: text.wordCount,
      coverage: text.coverage,
      progress: text.progress,
    }
  }
}
