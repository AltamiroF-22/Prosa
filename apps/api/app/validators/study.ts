import vine from '@vinejs/vine'

/** POST /cards: card a partir de uma palavra do dicionário. */
export const createCardValidator = vine.create({
  lexemeId: vine.number().withoutDecimals().positive(),
  senseId: vine.number().withoutDecimals().positive().nullable().optional(),
  // Uma frase com a palavra: com o sentido, ela vira os cards da frase
  example: vine.string().trim().maxLength(1000).nullable().optional(),
})
