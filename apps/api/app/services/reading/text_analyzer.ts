import {
  getLanguageAdapter,
  type LanguageAdapter,
  type LanguageCode,
  type AnalyzedToken,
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

export type { AnalyzedToken }

export interface Analysis {
  tokens: AnalyzedToken[]
  wordCount: number
  /**
   * Cobertura aproximada: % das palavras do texto (contando repetições)
   * marcadas aqui com o sentido sabido ("já sei") ou cuja palavra tem algum
   * card em estudo no degrau ≥ 3. É aproximada porque o domínio é do
   * sentido, e uma palavra sem marca não diz em que sentido foi usada: por
   * isso o "já sei" só conta onde a palavra está marcada (o sentido certo).
   */
  coverage: number
}

/**
 * Como uma marca aparece no leitor, pelo card do sentido. Não há
 * "dominada" por palavra: o domínio é do sentido, no histórico do card.
 */
export function wordState(card: { step: number; lapses: number; knownAt: unknown }): WordState {
  if (card.knownAt) return 'sabida'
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
  /**
   * `knownSpans`: as marcas deste texto cujo card está sabido. As palavras
   * dentro delas contam na cobertura, no sentido certo.
   */
  async analyze(
    user: Owner,
    language: LanguageCode,
    body: string,
    knownSpans: { start: number; end: number }[] = []
  ): Promise<Analysis> {
    const adapter = getLanguageAdapter(language)
    const tokens = await this.tokenize(user, adapter, body)

    const words = tokens.filter((token) => token.isWord)
    const keys = [...new Set(words.map((token) => this.key(adapter, token.text)))]
    const lexemesByKey = await this.lexemesByKey(user, language, keys)

    // O melhor degrau entre os cards ativos de cada palavra (um por sentido).
    // Um sentido sabido deixa a palavra "estudada", mas fora de uma marca não
    // conta como domínio: em outro sentido ela não é sabida.
    const lexemeIds = [...lexemesByKey.values()].flat().map((lexeme) => lexeme.id)
    const bestStepByLexeme = new Map<number, number>()
    for (const ids of chunks(lexemeIds)) {
      const cards = await Card.ownedBy(user).whereIn('lexeme_id', ids).whereNull('archived_at')
      for (const card of cards) {
        const step = card.known ? 0 : card.step
        bestStepByLexeme.set(
          card.lexemeId,
          Math.max(step, bestStepByLexeme.get(card.lexemeId) ?? 0)
        )
      }
    }
    const inKnownSpan = (token: Token) =>
      knownSpans.some((span) => token.start >= span.start && token.end <= span.end)

    let known = 0
    const analyzed = tokens.map((token): AnalyzedToken => {
      if (!token.isWord) return { ...token, lexemeId: null, markId: null, state: null }

      const candidates = lexemesByKey.get(this.key(adapter, token.text)) ?? []
      // o lexema que já tem card ganha; depois o compartilhado; depois o do usuário
      const lexeme =
        candidates.find((candidate) => bestStepByLexeme.has(candidate.id)) ??
        candidates.find((candidate) => candidate.ownerUserId === null) ??
        candidates[0]
      const bestStep = lexeme ? bestStepByLexeme.get(lexeme.id) : undefined
      if (inKnownSpan(token) || (bestStep !== undefined && bestStep >= 3)) known++

      // a marca deste texto (com a cor do card do sentido) entra no ReadingService
      return {
        ...token,
        lexemeId: lexeme?.id ?? null,
        markId: null,
        state: bestStep === undefined ? null : 'estudada',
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
