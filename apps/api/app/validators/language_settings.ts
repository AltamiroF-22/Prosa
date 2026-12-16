import vine from '@vinejs/vine'
import { LANGUAGE_CODES, LANGUAGE_LEVELS, MAX_NEW_PER_DAY, SCAFFOLDS } from '@prosa/shared'

/** GET /language-settings?language= */
export const languageSettingsQueryValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
})

/**
 * PATCH /language-settings/:language: só o que muda. `newPerDay` nulo e um
 * andaime nulo voltam ao padrão do nível.
 */
export const languageSettingsValidator = vine.create({
  level: vine.enum(LANGUAGE_LEVELS).optional(),
  newPerDay: vine.number().withoutDecimals().range([0, MAX_NEW_PER_DAY]).nullable().optional(),
  scaffolds: vine
    .object(
      Object.fromEntries(
        SCAFFOLDS.map((scaffold) => [
          scaffold,
          vine.boolean({ strict: true }).nullable().optional(),
        ])
      )
    )
    .optional(),
  params: vine.object({ language: vine.enum(LANGUAGE_CODES) }),
})
