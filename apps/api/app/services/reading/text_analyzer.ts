import {
  getLanguageAdapter,
  type LanguageAdapter,
  type LanguageCode,
  type Token,
  type WordState,
} from '@prosa/shared'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import type { Owner } from '#models/mixins/owned_by_user'

/** Até quantos tokens vizinhos e quantos caracteres uma junção pode ter. */
const MERGE_MAX_TOKENS = 4
const MERGE_MAX_CHARS = 6
/** Tamanho máximo de token que se tenta quebrar em palavras do dicionário. */
const SPLIT_MAX_CHARS = 8
const CHUNK = 1000

export interface AnalyzedToken extends Token {
  lexemeId: number | null
  cardId: number | null
  state: WordState | null
}

export interface Analysis {
  tokens: AnalyzedToken[]
  wordCount: number
  /** % das palavras do texto (contando repetições) com card no degrau ≥ 3. */
  coverage: number
}

/** Como a palavra aparece no leitor, pelo card do usuário. */
export function wordState(card: { step: number; lapses: number }): WordState {
  if (card.step >= 5) return 'dom'
  if (card.lapses >= 2) return 'trava'
  if (card.step >= 3) return 'alvo'
  return 'user'
}

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK))
  return out
}

/**
 * Lê um texto para um usuário: separa em palavras (LanguageAdapter), deixa
 * o dicionário corrigir a segmentação quando o idioma pede, liga cada
 * palavra ao lexema e ao card do usuário e calcula a cobertura.
 *
 * Os tokens são calculados na hora e não guardados: o texto não muda, mas
 * o dicionário (inclusive os lexemas do próprio usuário) e o estado dos
 * cards mudam o tempo todo.
 */
export default class TextAnalyzer {
  async analyze(user: Owner, language: LanguageCode, body: string): Promise<Analysis> {
    const adapter = getLanguageAdapter(language)
    const tokens = await this.tokenize(user, adapter, body)

    const words = tokens.filter((token) => token.isWord)
    const keys = [...new Set(words.map((token) => this.key(adapter, token.text)))]
    const lexemesByKey = await this.lexemesByKey(user, language, keys)

    const lexemeIds = [...lexemesByKey.values()].flat().map((lexeme) => lexeme.id)
    const cardByLexeme = new Map<number, Card>()
    for (const ids of chunks(lexemeIds)) {
      const cards = await Card.ownedBy(user).whereIn('lexeme_id', ids)
      for (const card of cards) cardByLexeme.set(card.lexemeId, card)
    }

    let known = 0
    const analyzed = tokens.map((token): AnalyzedToken => {
      if (!token.isWord) return { ...token, lexemeId: null, cardId: null, state: null }

      const candidates = lexemesByKey.get(this.key(adapter, token.text)) ?? []
      // o lexema que já tem card ganha; depois o compartilhado; depois o do usuário
      const lexeme =
        candidates.find((candidate) => cardByLexeme.has(candidate.id)) ??
        candidates.find((candidate) => candidate.ownerUserId === null) ??
        candidates[0]
      const card = lexeme ? cardByLexeme.get(lexeme.id) : undefined
      if (card && card.step >= 3) known++

      return {
        ...token,
        lexemeId: lexeme?.id ?? null,
        cardId: card?.id ?? null,
        state: card ? wordState(card) : null,
      }
    })

    const wordCount = words.length
    return {
      tokens: analyzed,
      wordCount,
      coverage: wordCount === 0 ? 0 : Math.round((known / wordCount) * 100),
    }
  }

  /**
   * Tokens do texto. Se o idioma pede (mandarim), o dicionário tem a
   * palavra final: um token que o dicionário não conhece mas que se
   * decompõe inteiro em palavras dele é quebrado, e tokens vizinhos que
   * juntos formam uma palavra do dicionário viram um token só.
   */
  async tokenize(user: Owner, adapter: LanguageAdapter, body: string): Promise<Token[]> {
    const base = adapter.tokenize(body)
    if (!adapter.mergesWithDictionary) return base

    const split = await this.splitUnknown(user, adapter.code, base)
    return this.mergeKnown(user, adapter.code, split)
  }

  private key(adapter: LanguageAdapter, term: string) {
    return adapter.normalize(term).toLowerCase()
  }

  /** Termos (exatos) que existem como palavra para o usuário. */
  private async knownTerms(user: Owner, language: LanguageCode, terms: string[]) {
    const known = new Set<string>()
    for (const part of chunks([...new Set(terms)])) {
      const rows = await Lexeme.visibleTo(user)
        .where('lexemes.language', language)
        .whereNot('lexemes.kind', 'phrase')
        .whereRaw('lexemes.term = any(?)', [part])
        .select('lexemes.term')
      for (const row of rows) known.add(row.term)
    }
    return known
  }

  private async splitUnknown(user: Owner, language: LanguageCode, tokens: Token[]) {
    const terms: string[] = []
    for (const token of tokens) {
      if (!token.isWord || token.text.length < 2 || token.text.length > SPLIT_MAX_CHARS) continue
      terms.push(token.text)
      for (let i = 0; i < token.text.length; i++) {
        for (let j = i + 1; j <= token.text.length; j++) terms.push(token.text.slice(i, j))
      }
    }
    if (terms.length === 0) return tokens
    const known = await this.knownTerms(user, language, terms)

    return tokens.flatMap((token) => {
      if (!token.isWord || token.text.length < 2 || known.has(token.text)) return [token]
      const pieces = this.maxMatch(token.text, known)
      if (!pieces) return [token]

      let offset = token.start
      return pieces.map((piece) => {
        const piecesToken = { text: piece, start: offset, end: offset + piece.length, isWord: true }
        offset += piece.length
        return piecesToken
      })
    })
  }

  /** Quebra o termo nas palavras mais longas do dicionário; null se sobrar pedaço desconhecido. */
  private maxMatch(text: string, known: Set<string>): string[] | null {
    const pieces: string[] = []
    let i = 0
    while (i < text.length) {
      let found = ''
      for (let j = text.length; j > i; j--) {
        if (known.has(text.slice(i, j))) {
          found = text.slice(i, j)
          break
        }
      }
      if (!found) return null
      pieces.push(found)
      i += found.length
    }
    return pieces.length > 1 ? pieces : null
  }

  private async mergeKnown(user: Owner, language: LanguageCode, tokens: Token[]) {
    const windows = (i: number) => {
      const out: { text: string; last: number }[] = []
      let text = tokens[i].text
      for (let k = 1; k < MERGE_MAX_TOKENS; k++) {
        const next = tokens[i + k]
        if (!next?.isWord) break
        text += next.text
        if (text.length > MERGE_MAX_CHARS) break
        out.push({ text, last: i + k })
      }
      return out
    }

    const candidates = tokens.flatMap((token, i) =>
      token.isWord ? windows(i).map((window) => window.text) : []
    )
    if (candidates.length === 0) return tokens
    const known = await this.knownTerms(user, language, candidates)

    const merged: Token[] = []
    let i = 0
    while (i < tokens.length) {
      const token = tokens[i]
      const longest = token.isWord
        ? windows(i)
            .reverse()
            .find((window) => known.has(window.text))
        : undefined

      if (longest) {
        merged.push({
          text: longest.text,
          start: token.start,
          end: tokens[longest.last].end,
          isWord: true,
        })
        i = longest.last + 1
      } else {
        merged.push(token)
        i++
      }
    }
    return merged
  }

  /** Lexemas visíveis ao usuário para cada chave normalizada. */
  private async lexemesByKey(user: Owner, language: LanguageCode, keys: string[]) {
    const byKey = new Map<string, Lexeme[]>()
    for (const part of chunks(keys)) {
      const lexemes = await Lexeme.visibleTo(user)
        .where('lexemes.language', language)
        .whereRaw('lower(lexemes.term) = any(?)', [part])
      for (const lexeme of lexemes) {
        const key = lexeme.term.toLowerCase()
        byKey.set(key, [...(byKey.get(key) ?? []), lexeme])
      }
    }
    return byKey
  }
}
