import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import {
  getLanguageAdapter,
  sentenceAround,
  type LanguageCode,
  type LexemeKind,
  type SourceKind,
  type WordState,
} from '@prosa/shared'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import Occurrence from '#models/occurrence'
import Text from '#models/text'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import CardService from '#services/study/card_service'
import TextAnalyzer, { wordState, type AnalyzedToken } from '#services/reading/text_analyzer'

/** Trecho mais longo que dá para marcar de uma vez, em caracteres. */
const MAX_MARK_CHARS = 300

export type HelpKind = 'reading' | 'translation'

/**
 * O que o painel da marca mostra. A leitura e as traduções NÃO vêm aqui:
 * só chegam pelo pedido de ajuda (reveal), que é contado. A definição no
 * próprio idioma (inglês explicado em inglês) aparece direto.
 */
export interface MarkView {
  occurrence: { id: number; start: number; end: number; sentence: string }
  card: { id: number; step: number; state: WordState; helpReveals: number }
  lexeme: {
    id: number
    term: string
    kind: LexemeKind
    isOwn: boolean
    definitions: string[]
    hasReading: boolean
    hasTranslation: boolean
  }
}

export interface TextView {
  text: {
    id: number
    sourceId: number
    language: LanguageCode
    title: string
    kind: SourceKind
    url: string | null
    author: string | null
    body: string
    wordCount: number
    progress: number
    coverage: number
  }
  tokens: AnalyzedToken[]
  /** Ocorrências marcadas neste texto, para pintar trechos. */
  marks: {
    id: number
    cardId: number
    start: number
    end: number
    kind: LexemeKind
    state: WordState
  }[]
}

function invalid(field: string, rule: string, message: string) {
  return new errors.E_VALIDATION_ERROR([{ field, rule, message }])
}

/**
 * O leitor: abrir um texto, marcar palavras e trechos, pedir ajuda e
 * registrar até onde se leu. Tudo parte de Model.ownedBy(user): texto de
 * outro usuário não é achado (404).
 */
@inject()
export default class ReadingService {
  constructor(
    private clock: Clock,
    private analyzer: TextAnalyzer,
    private cards: CardService
  ) {}

  private findText(user: Owner, textId: number) {
    return Text.ownedBy(user).where('texts.id', textId).preload('source').firstOrFail()
  }

  async show(user: Owner, textId: number): Promise<TextView> {
    const text = await this.findText(user, textId)
    const analysis = await this.analyzer.analyze(user, text.language, text.body)

    // A cobertura muda conforme o usuário aprende; o leitor a mantém em dia
    if (analysis.coverage !== text.coverage || analysis.wordCount !== text.wordCount) {
      text.coverage = analysis.coverage
      text.wordCount = analysis.wordCount
      await text.save()
    }

    const occurrences = await Occurrence.ownedBy(user)
      .where('occurrences.text_id', text.id)
      .preload('card', (card) => card.preload('lexeme'))
      .orderBy('char_start')

    return {
      text: {
        id: text.id,
        sourceId: text.sourceId,
        language: text.language,
        title: text.source.title,
        kind: text.source.kind,
        url: text.source.url,
        author: text.source.author,
        body: text.body,
        wordCount: text.wordCount,
        progress: text.progress,
        coverage: text.coverage,
      },
      tokens: analysis.tokens,
      marks: occurrences.map((occurrence) => ({
        id: occurrence.id,
        cardId: occurrence.cardId,
        start: occurrence.charStart,
        end: occurrence.charEnd,
        kind: occurrence.card.lexeme.kind,
        state: wordState(occurrence.card),
      })),
    }
  }

  /**
   * Marca a palavra ou o trecho que cobre [charStart, charEnd). O termo é
   * recortado do texto original no servidor, ajustado às bordas das
   * palavras. Uma palavra só = lexema do tipo "word"; várias = "phrase".
   * Se o dicionário não tem o termo, ele vira um lexema do usuário. O card
   * só é criado se ainda não existe; a ocorrência guarda a frase de origem.
   */
  async mark(user: Owner, textId: number, charStart: number, charEnd: number) {
    const text = await this.findText(user, textId)
    if (charEnd > text.body.length || charStart >= charEnd) {
      throw invalid('charEnd', 'range', 'Posição fora do texto')
    }

    const adapter = getLanguageAdapter(text.language)
    const analysis = await this.analyzer.analyze(user, text.language, text.body)
    const covered = analysis.tokens.filter(
      (token) => token.isWord && token.end > charStart && token.start < charEnd
    )
    if (covered.length === 0) {
      throw invalid('charStart', 'words', 'Não há palavra nesse trecho')
    }

    const start = covered[0].start
    const end = covered.at(-1)!.end
    if (end - start > MAX_MARK_CHARS) {
      throw invalid('charEnd', 'length', `Trecho longo demais (máximo de ${MAX_MARK_CHARS} letras)`)
    }

    const kind: LexemeKind = covered.length === 1 ? 'word' : 'phrase'
    const term = adapter.normalize(text.body.slice(start, end))
    const lexeme =
      (covered.length === 1 && covered[0].lexemeId
        ? await Lexeme.visibleTo(user).where('lexemes.id', covered[0].lexemeId).first()
        : await this.findLexeme(user, text.language, term)) ??
      (await this.createOwnLexeme(user, text.language, term, kind))

    const sentence = sentenceAround(adapter, text.body, start, end)

    let card = await Card.ownedBy(user).where('lexeme_id', lexeme.id).first()
    if (!card) {
      card = await this.cards.create(user, { lexemeId: lexeme.id, example: sentence.text })
    } else if (card.example === null) {
      card.example = sentence.text
      await card.save()
    }

    let occurrence = await Occurrence.ownedBy(user)
      .where({ text_id: text.id, card_id: card.id, char_start: start, char_end: end })
      .first()
    const created = occurrence === null
    if (!occurrence) {
      occurrence = await Occurrence.create({
        userId: user.id,
        cardId: card.id,
        textId: text.id,
        language: text.language,
        sentence: sentence.text,
        charStart: start,
        charEnd: end,
        createdAt: DateTime.fromJSDate(this.clock.now()),
      })
    }

    return { created, mark: await this.markView(user, occurrence) }
  }

  /** O painel de uma marca, sem a ajuda escondida. */
  async markView(user: Owner, occurrence: Occurrence): Promise<MarkView> {
    const card = await Card.ownedBy(user)
      .where('cards.id', occurrence.cardId)
      .preload('lexeme', (lexeme) => lexeme.preload('readings').preload('glosses'))
      .firstOrFail()
    const lexeme = card.lexeme

    return {
      occurrence: {
        id: occurrence.id,
        start: occurrence.charStart,
        end: occurrence.charEnd,
        sentence: occurrence.sentence,
      },
      card: { id: card.id, step: card.step, state: wordState(card), helpReveals: card.helpReveals },
      lexeme: {
        id: lexeme.id,
        term: lexeme.term,
        kind: lexeme.kind,
        isOwn: lexeme.ownerUserId !== null,
        // definição no próprio idioma (monolíngue) aparece direto
        definitions: lexeme.glosses
          .filter((gloss) => gloss.lang === (lexeme.language as string))
          .map((gloss) => gloss.definition),
        hasReading: lexeme.readings.length > 0,
        hasTranslation: lexeme.glosses.some((gloss) => gloss.lang !== (lexeme.language as string)),
      },
    }
  }

  /**
   * Ajuda sob pedido: devolve a leitura ou as traduções do card e soma um
   * em help_reveals. É o único caminho pelo qual a ajuda chega ao leitor.
   */
  async reveal(user: Owner, cardId: number, what: HelpKind) {
    const card = await Card.ownedBy(user)
      .where('cards.id', cardId)
      .preload('lexeme', (lexeme) =>
        lexeme
          .preload('readings', (readings) => readings.orderBy('is_primary', 'desc').orderBy('id'))
          .preload('glosses', (glosses) => glosses.orderBy('id'))
      )
      .firstOrFail()

    await db.from('cards').where('id', card.id).increment('help_reveals', 1)
    const lexeme = card.lexeme

    return {
      cardId: card.id,
      helpReveals: card.helpReveals + 1,
      what,
      readings:
        what === 'reading'
          ? lexeme.readings.map((reading) => ({
              reading: reading.reading,
              isPrimary: reading.isPrimary,
            }))
          : [],
      translations:
        what === 'translation'
          ? lexeme.glosses
              .filter((gloss) => gloss.lang !== (lexeme.language as string))
              .map((gloss) => ({ lang: gloss.lang, definition: gloss.definition }))
          : [],
    }
  }

  /** Progresso de leitura (0 a 100). Só aumenta. */
  async progress(user: Owner, textId: number, progress: number) {
    const text = await this.findText(user, textId)
    if (progress > text.progress) {
      text.progress = progress
      await text.save()
    }
    return { textId: text.id, progress: text.progress }
  }

  /** Lexema visível com esse termo: o que já tem card, o compartilhado, o do usuário. */
  private async findLexeme(user: Owner, language: LanguageCode, term: string) {
    const candidates = await Lexeme.visibleTo(user)
      .where('lexemes.language', language)
      .whereRaw('lower(lexemes.term) = ?', [term.toLowerCase()])
    if (candidates.length === 0) return null

    const withCard = await Card.ownedBy(user).whereIn(
      'lexeme_id',
      candidates.map((candidate) => candidate.id)
    )
    return (
      candidates.find((candidate) => withCard.some((card) => card.lexemeId === candidate.id)) ??
      candidates.find((candidate) => candidate.ownerUserId === null) ??
      candidates[0]
    )
  }

  private async createOwnLexeme(
    user: Owner,
    language: LanguageCode,
    term: string,
    kind: LexemeKind
  ) {
    return Lexeme.create({
      language,
      term,
      sense: '',
      kind,
      level: null,
      frequencyRank: null,
      ownerUserId: user.id,
    })
  }
}
