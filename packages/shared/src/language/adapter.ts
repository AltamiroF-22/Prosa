/**
 * Idiomas que o Prosa conhece. Um idioma novo entra aqui e ganha um
 * adapter em ./registry.ts; nenhum outro lugar do sistema muda.
 */
export const LANGUAGE_CODES = ['en', 'zh'] as const
export type LanguageCode = (typeof LANGUAGE_CODES)[number]

export type ReadingSystem = 'ipa' | 'pinyin'

/** Um pedaço do texto: palavra estudável ou o que fica entre elas. */
export interface Token {
  text: string
  isWord: boolean
}

/**
 * Tudo que muda por idioma fica atrás desta interface. Fora dela não
 * existe `if (lang === 'zh')`: quem precisa de comportamento por idioma
 * pede o adapter com getLanguageAdapter() e chama um destes métodos.
 */
export interface LanguageAdapter {
  readonly code: LanguageCode
  /** Nome do idioma como aparece no seletor da interface. */
  readonly label: string
  readonly readingSystem: ReadingSystem
  /** Limite padrão de palavras novas por dia, quando o usuário não escolheu outro. */
  readonly defaultNewPerDay: number

  /** Como separar o texto em palavras. */
  tokenize(text: string): Token[]
  /** Qual é a leitura da palavra (IPA ou pinyin); null se desconhecida. */
  reading(word: string): string | null
  /** Como comparar uma resposta digitada com a esperada. */
  matchesAnswer(expected: string, typed: string): boolean
  /** Qual é o nível da palavra (ex.: CEFR ou HSK); null se desconhecido. */
  level(word: string): string | null
}

/** Lançado pelas implementações que ainda não existem (etapa 0). */
export class NotImplementedError extends Error {
  constructor(language: LanguageCode, method: string) {
    super(`LanguageAdapter "${language}": ${method}() ainda não foi implementado`)
    this.name = 'NotImplementedError'
  }
}
