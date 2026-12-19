import vine from '@vinejs/vine'
import { LANGUAGE_CODES, SOURCE_KINDS, TEXT_LENGTHS, TEXT_TOPICS } from '@prosa/shared'

/** Tamanho máximo de um texto colado, em caracteres. */
export const MAX_BODY_CHARS = 100_000

/** POST /sources: colar um texto. */
export const createSourceValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
  title: vine.string().trim().minLength(1).maxLength(200),
  kind: vine.enum(SOURCE_KINDS),
  url: vine.string().trim().url().maxLength(2048).nullable().optional(),
  author: vine.string().trim().maxLength(200).nullable().optional(),
  // Sem trim nem nenhuma limpeza: o texto é guardado exatamente como veio
  body: vine.string().minLength(1).maxLength(MAX_BODY_CHARS),
})

/** POST /sources/difficulty: a dificuldade do texto antes de salvar (VUL-49). */
export const sourceDifficultyValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
  body: vine.string().minLength(1).maxLength(MAX_BODY_CHARS),
})

/** POST /sources/write: o texto escrito pela IA no nível da pessoa (VUL-50). */
export const writeTextValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
  topic: vine.enum(TEXT_TOPICS),
  length: vine.enum(TEXT_LENGTHS),
})

/** GET /sources?language= */
export const listSourcesValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
})

/** POST /texts/:id/marks: a posição no texto; `known` = "já sei" (neste sentido). */
export const markValidator = vine.create({
  charStart: vine.number().withoutDecimals().min(0),
  charEnd: vine.number().withoutDecimals().min(1),
  known: vine.boolean().optional(),
})

/** PUT /occurrences/:id/known: "já sei" (true) ou "voltar a estudar" (false). */
export const knownValidator = vine.create({
  known: vine.boolean(),
})

/** POST /texts/:id/word-translation e /translation: a palavra ou o trecho do menu. */
export const translationValidator = vine.create({
  charStart: vine.number().withoutDecimals().min(0),
  charEnd: vine.number().withoutDecimals().min(1),
})

/** GET /texts/:id/definition?charStart=&charEnd=: consultar a palavra ou o trecho do menu. */
export const definitionValidator = vine.create({
  charStart: vine.number().withoutDecimals().min(0),
  charEnd: vine.number().withoutDecimals().min(1),
  /** O toque na palavra (VUL-47): a leitura e o significado em português. */
  glance: vine.boolean().optional(),
})

/** PATCH /texts/:id/progress */
export const progressValidator = vine.create({
  progress: vine.number().withoutDecimals().min(0).max(100),
})

/** POST /cards/:id/reveal: pedir a leitura ou a tradução. */
export const revealValidator = vine.create({
  what: vine.enum(['reading', 'translation'] as const),
  // a marca de onde veio o pedido: a leitura escolhida e a explicação daquele texto
  occurrenceId: vine.number().withoutDecimals().positive().optional(),
})

/** PUT /occurrences/:id/sense: o usuário escolhe o sentido. */
export const chooseSenseValidator = vine.create({
  senseId: vine.number().withoutDecimals().positive(),
})

/** GET /decks?language= */
export const listDecksValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
})

/**
 * POST /reading-doubts: os caracteres sabidos cuja leitura a pessoa pediu
 * (tocou na palavra), cada um na leitura que estava escondida (VUL-46).
 */
export const readingDoubtValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
  characters: vine
    .array(
      vine.object({
        // um caractere só (um code point)
        character: vine.string().regex(/^.$/u),
        reading: vine.string().trim().minLength(1).maxLength(16),
      })
    )
    .minLength(1)
    .maxLength(40),
})
