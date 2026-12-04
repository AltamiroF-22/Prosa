import vine from '@vinejs/vine'
import { LANGUAGE_CODES } from '@prosa/shared'
import { MAX_EXERCISE_CARDS } from '#services/ai/exercise_service'

/** GET /review?language= */
export const reviewQueueValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
})

/** POST /review/exercises */
export const reviewExercisesValidator = vine.create({
  cardIds: vine
    .array(vine.number().withoutDecimals().positive())
    .minLength(1)
    .maxLength(MAX_EXERCISE_CARDS)
    .distinct(),
})
