import vine from '@vinejs/vine'
import { AUDIO_VOICES, LANGUAGE_CODES } from '@prosa/shared'
import audioConfig from '#config/audio'

/** GET /audio?text=&language=&voice= */
export const audioValidator = vine.create({
  text: vine.string().trim().minLength(1).maxLength(audioConfig.maxTextChars),
  language: vine.enum(LANGUAGE_CODES),
  voice: vine.enum(AUDIO_VOICES).optional(),
})

/** PUT /audio/keys/:provider: a chave que o usuário trouxe. */
export const audioKeyValidator = vine.create({
  apiKey: vine.string().trim().minLength(8).maxLength(256),
})
