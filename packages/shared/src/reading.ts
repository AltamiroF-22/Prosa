import type { GlossLang, LexemeKind } from './dictionary.js'
import type { LanguageCode, Token } from './language/adapter.js'
import type { SourceKind, WordState } from './study.js'

/**
 * Respostas da API de fontes e do leitor. A API e o front usam os mesmos
 * tipos.
 */

/** Uma fonte na lista (GET /sources). */
export interface SourceSummary {
  id: number
  title: string
  kind: SourceKind
  url: string | null
  author: string | null
  createdAt: string
  textId: number
  wordCount: number
  /** % das palavras do texto com card no degrau ≥ 3. */
  coverage: number
  /** % lido. */
  progress: number
}

/** Um token do texto, ligado ao lexema e ao card do usuário. */
export interface AnalyzedToken extends Token {
  lexemeId: number | null
  cardId: number | null
  state: WordState | null
}

/** Uma marca já feita neste texto (para pintar trechos). */
export interface TextMark {
  id: number
  cardId: number
  start: number
  end: number
  kind: LexemeKind
  state: WordState
}

/** GET /texts/:id */
export interface TextView {
  text: {
    id: number
    sourceId: number
    language: LanguageCode
    title: string
    kind: SourceKind
    url: string | null
    author: string | null
    /** Exatamente como foi colado. */
    body: string
    wordCount: number
    progress: number
    coverage: number
  }
  tokens: AnalyzedToken[]
  marks: TextMark[]
}

/**
 * Painel de uma marca (POST /texts/:id/marks). A leitura e as traduções
 * não vêm aqui: só pelo pedido de ajuda (reveal), que é contado.
 */
export interface MarkView {
  occurrence: { id: number; start: number; end: number; sentence: string }
  card: { id: number; step: number; state: WordState; helpReveals: number }
  lexeme: {
    id: number
    term: string
    kind: LexemeKind
    /** Lexema criado pelo usuário (o dicionário não tinha). */
    isOwn: boolean
    /** Definições no próprio idioma (inglês explicado em inglês): aparecem direto. */
    definitions: string[]
    hasReading: boolean
    hasTranslation: boolean
  }
}

export const HELP_KINDS = ['reading', 'translation'] as const
export type HelpKind = (typeof HELP_KINDS)[number]

/** POST /cards/:id/reveal */
export interface RevealResult {
  cardId: number
  helpReveals: number
  what: HelpKind
  readings: { reading: string; isPrimary: boolean }[]
  translations: { lang: GlossLang; definition: string }[]
}
