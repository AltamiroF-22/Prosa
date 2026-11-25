/** Tipos de entrada do dicionário. */
export const LEXEME_KINDS = ['word', 'phrase', 'chunk', 'char'] as const
export type LexemeKind = (typeof LEXEME_KINDS)[number]

/** Idiomas em que um significado pode estar escrito. */
export const GLOSS_LANGS = ['en', 'pt'] as const
export type GlossLang = (typeof GLOSS_LANGS)[number]
