import { inject } from '@adonisjs/core'
import {
  characterReadings,
  getLanguageAdapter,
  knownCharacters,
  type AnalyzedToken,
  type KnownWord,
  type LanguageCode,
} from '@prosa/shared'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import LexemeReading from '#models/lexeme_reading'
import type { Owner } from '#models/mixins/owned_by_user'
import ReadingDoubtService, { cardReadings } from '#services/reading/reading_doubt_service'
import { progressOf } from '#services/study/card_progress'

const CHUNK = 1000

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK))
  return out
}

/**
 * O pinyin sobre o texto, caractere por caractere (VUL-46). O saber é do
 * sentido (o card), não do caractere; por isso o caractere sabido sai das
 * palavras que a pessoa estuda: as com a tradução firme (o `alvo`) ou com
 * um sentido sabido ("já sei"), cada caractere na leitura daquela palavra.
 * A regra é do shared (`knownCharacters`, `characterReadings`); aqui só se
 * junta o que ela precisa. Calculado na hora, como as cores do texto.
 *
 * A leitura vem sempre do dicionário, nunca do segmentador.
 */
@inject()
export default class CharacterReadingService {
  constructor(private doubts: ReadingDoubtService) {}

  /** Os caracteres que a pessoa sabe no idioma (chaves de `characterKey`), fora as dúvidas. */
  async known(user: Owner, language: LanguageCode): Promise<Set<string>> {
    const adapter = getLanguageAdapter(language)
    if (!adapter.readingByCharacter) return new Set()

    const cards = await Card.ownedBy(user)
      .where('cards.language', language)
      .whereNull('cards.archived_at')
      .preload('sense')
      .preload('lexeme', (lexeme) => lexeme.preload('readings'))
    const progress = await progressOf(
      user,
      cards.filter((card) => !card.known).map((card) => card.id)
    )

    const words: KnownWord[] = []
    for (const card of cards) {
      if (!card.known && !progress.get(card.id)?.firm) continue
      for (const reading of cardReadings(card)) words.push({ term: card.lexeme.term, reading })
    }
    return knownCharacters(adapter, words, { doubts: await this.doubts.active(user, language) })
  }

  /**
   * Põe em cada palavra a leitura de cada caractere e se ela está escondida
   * para esta pessoa. `markedReadings`: a leitura do sentido marcado neste
   * texto, por posição (`start:end`); nas outras palavras valem as leituras
   * do dicionário, a principal primeiro.
   */
  async annotate(
    user: Owner,
    language: LanguageCode,
    tokens: AnalyzedToken[],
    markedReadings: Map<string, string> = new Map()
  ): Promise<AnalyzedToken[]> {
    const adapter = getLanguageAdapter(language)
    if (!adapter.readingByCharacter) return tokens

    const known = await this.known(user, language)
    const lexemeIds = [
      ...new Set(tokens.flatMap((token) => (token.lexemeId ? [token.lexemeId] : []))),
    ]
    const readingsOf = await this.readingsByLexeme(lexemeIds)

    const readingsFor = (token: AnalyzedToken) => {
      const marked = markedReadings.get(`${token.start}:${token.end}`)
      if (marked) return [marked]
      return token.lexemeId ? (readingsOf.get(token.lexemeId) ?? []) : []
    }

    // a palavra que o dicionário não tem (ou cuja leitura não se divide)
    // fica com a leitura de cada caractere sozinho, sem esconder
    const lonely = new Set<string>()
    for (const token of tokens) {
      if (!token.isWord) continue
      const readings = readingsFor(token)
      if (readings.every((reading) => adapter.splitReading(token.text, reading) === null)) {
        for (const char of token.text) lonely.add(char)
      }
    }
    const single = await this.singleCharacterReadings(user, language, [...lonely])

    return tokens.map((token) => {
      if (!token.isWord) return token
      const chars = characterReadings(
        adapter,
        token.text,
        readingsFor(token),
        known,
        (char) => single.get(char) ?? null
      )
      return { ...token, chars }
    })
  }

  /** As leituras de cada lexema, a principal primeiro. */
  private async readingsByLexeme(lexemeIds: number[]) {
    const byLexeme = new Map<number, string[]>()
    for (const ids of chunks(lexemeIds)) {
      const rows = await LexemeReading.query()
        .whereIn('lexeme_id', ids)
        .orderBy('is_primary', 'desc')
        .orderBy('id')
      for (const row of rows) {
        byLexeme.set(row.lexemeId, [...(byLexeme.get(row.lexemeId) ?? []), row.reading])
      }
    }
    return byLexeme
  }

  /** A leitura principal de cada caractere sozinho, do dicionário que a pessoa enxerga. */
  private async singleCharacterReadings(user: Owner, language: LanguageCode, chars: string[]) {
    const result = new Map<string, string>()
    for (const part of chunks(chars)) {
      const lexemes = await Lexeme.visibleTo(user)
        .where('lexemes.language', language)
        .whereIn('lexemes.term', part)
        .preload('readings', (readings) => readings.orderBy('is_primary', 'desc').orderBy('id'))
      for (const lexeme of lexemes) {
        const reading = lexeme.readings[0]?.reading
        if (reading && !result.has(lexeme.term)) result.set(lexeme.term, reading)
      }
    }
    return result
  }
}
