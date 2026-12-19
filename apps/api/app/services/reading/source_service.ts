import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import {
  textExcerpt,
  type LanguageCode,
  type LanguageLevel,
  type SourceKind,
  type SourceOrigin,
  type SourceSummary,
  type TextDifficulty,
} from '@prosa/shared'
import Source from '#models/source'
import Text from '#models/text'
import Deck from '#models/deck'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import TextAnalyzer from '#services/reading/text_analyzer'
import LanguageSettingsService from '#services/study/language_settings_service'

export interface CreateSourceData {
  language: LanguageCode
  title: string
  kind: SourceKind
  url?: string | null
  author?: string | null
  /** O texto exatamente como foi colado (ou como a IA escreveu). */
  body: string
  /** Padrão: colado. */
  origin?: SourceOrigin
}

export type SourceListItem = SourceSummary

/**
 * Fontes do usuário. Colar um texto cria, de uma vez, a fonte, o texto
 * (guardado como veio) e o baralho daquele texto.
 *
 * Cada texto vem com a dificuldade para a pessoa (VUL-49), calculada na hora:
 * ela muda conforme a pessoa aprende e quando troca de nível.
 */
@inject()
export default class SourceService {
  constructor(
    private clock: Clock,
    private analyzer: TextAnalyzer,
    private settings: LanguageSettingsService
  ) {}

  async personLevel(user: Owner, language: LanguageCode): Promise<LanguageLevel | null> {
    const setting = await this.settings.find(user, language)
    return setting?.level ?? null
  }

  /**
   * A dificuldade de um texto antes de salvar, para o aviso ao colar. Não
   * grava nada.
   */
  async difficulty(user: Owner, language: LanguageCode, body: string): Promise<TextDifficulty> {
    const analysis = await this.analyzer.analyze(user, language, body)
    return this.analyzer.difficulty(language, analysis, await this.personLevel(user, language))
  }

  async create(user: Owner, data: CreateSourceData): Promise<SourceListItem> {
    const analysis = await this.analyzer.analyze(user, data.language, data.body)
    if (analysis.wordCount === 0) {
      throw new errors.E_VALIDATION_ERROR([
        { field: 'body', rule: 'words', message: 'O texto não tem nenhuma palavra para ler' },
      ])
    }

    const difficulty = this.analyzer.difficulty(
      data.language,
      analysis,
      await this.personLevel(user, data.language)
    )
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
        origin: data.origin ?? 'colado',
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

    return this.toListItem(source, text, difficulty)
  }

  /** Fontes do usuário num idioma, das mais novas para as mais antigas. */
  async list(user: Owner, language: LanguageCode): Promise<SourceListItem[]> {
    const sources = await Source.ownedBy(user)
      .where('sources.language', language)
      .preload('texts', (texts) => texts.orderBy('id'))
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')

    const level = await this.personLevel(user, language)
    const items: SourceListItem[] = []
    for (const source of sources) {
      const text = source.texts[0]
      if (!text) continue
      const analysis = await this.analyzer.analyze(user, language, text.body)
      items.push(this.toListItem(source, text, this.analyzer.difficulty(language, analysis, level)))
    }
    return items
  }

  private toListItem(source: Source, text: Text, difficulty: TextDifficulty): SourceListItem {
    return {
      id: source.id,
      title: source.title,
      kind: source.kind,
      origin: source.origin,
      url: source.url,
      author: source.author,
      createdAt: source.createdAt.toISO()!,
      textId: text.id,
      wordCount: text.wordCount,
      coverage: text.coverage,
      progress: text.progress,
      excerpt: textExcerpt(text.body),
      difficulty,
    }
  }
}
