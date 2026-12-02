import vine from '@vinejs/vine'
import { LANGUAGE_CODES, REVIEW_ANSWERS } from '@prosa/shared'

/** GET /queue?language=en */
export const queueValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
})

/** POST /cards: card a partir de uma palavra do dicionário. */
export const createCardValidator = vine.create({
  lexemeId: vine.number().withoutDecimals().positive(),
  senseId: vine.number().withoutDecimals().positive().nullable().optional(),
  // Frase de origem; na etapa 2 o exemplo passa a vir das ocorrências
  example: vine.string().trim().maxLength(1000).nullable().optional(),
})

/** POST /cards/:id/answer */
export const answerValidator = vine.create({
  answer: vine.enum(REVIEW_ANSWERS),
  typed: vine.string().trim().maxLength(500).nullable().optional(),
  helpUsed: vine.boolean().optional(),
  elapsedMs: vine.number().withoutDecimals().min(0).max(3_600_000).nullable().optional(),
})
