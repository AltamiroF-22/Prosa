import vine from '@vinejs/vine'
import { TIPS } from '@prosa/shared'

/** POST /tips/seen: as dicas que a pessoa viu ou pulou (uma, ou todas de uma vez). */
export const dismissTipsValidator = vine.create({
  tips: vine
    .array(vine.enum(TIPS))
    .minLength(1)
    .maxLength(TIPS.length * 2),
})
