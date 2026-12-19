import vine from '@vinejs/vine'
import { LANGUAGE_CODES, MAX_REVIEW_HINTS, REVIEW_ANSWERS } from '@prosa/shared'

/** GET /review?language= */
export const reviewQueueValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
})

/** POST /review/cards/:id/answer */
export const answerValidator = vine.create({
  answer: vine.enum(REVIEW_ANSWERS),
  typed: vine.string().trim().maxLength(500).nullable().optional(),
  helpUsed: vine.boolean().optional(),
  /** Até que dica a pessoa foi (VUL-36): toda dica conta como ajuda. */
  hintsUsed: vine.number().withoutDecimals().min(0).max(MAX_REVIEW_HINTS).optional(),
  elapsedMs: vine.number().withoutDecimals().min(0).max(3_600_000).nullable().optional(),
  /** A resposta que a correção sugeriu: só registro, a data vem de `answer`. */
  suggestedAnswer: vine.enum(REVIEW_ANSWERS).nullable().optional(),
  /** A resposta foi falada (VUL-38): `typed` é o que o app entendeu. */
  spoken: vine.boolean().optional(),
})

/** POST /review/cards/:id/correction */
export const correctionValidator = vine.create({
  typed: vine.string().trim().minLength(1).maxLength(500),
})

/** POST /review/cards/:id/copy: o primeiro contato (VUL-52), a frase copiada ou repetida. */
export const copyValidator = vine.create({
  typed: vine.string().trim().minLength(1).maxLength(500),
  /** Repetiu em voz alta: `typed` é o que o app entendeu. */
  spoken: vine.boolean().optional(),
  /** Pediu a leitura (pinyin ou IPA) da frase: conta como ajuda. */
  helpUsed: vine.boolean().optional(),
  elapsedMs: vine.number().withoutDecimals().min(0).max(3_600_000).nullable().optional(),
})
