import vine from '@vinejs/vine'
import { LANGUAGE_CODES } from '@prosa/shared'
import audioConfig from '#config/audio'

const voiceId = () => vine.string().trim().minLength(1).maxLength(64)

/** GET /audio?text=&language=, com provider e voiceId para ouvir uma voz antes de escolher. */
export const audioValidator = vine.create({
  text: vine.string().trim().minLength(1).maxLength(audioConfig.maxTextChars),
  language: vine.enum(LANGUAGE_CODES),
  provider: vine.string().trim().maxLength(32).optional().requiredIfExists('voiceId'),
  voiceId: voiceId().optional().requiredIfExists('provider'),
})

/** GET /audio/timed?text=&language=: uma frase solta, com o tempo de cada palavra (a revisão). */
export const timedAudioValidator = vine.create({
  text: vine.string().trim().minLength(1).maxLength(audioConfig.maxTextChars),
  language: vine.enum(LANGUAGE_CODES),
})

/** PUT /audio/keys/:provider: a chave que o usuário trouxe. */
export const audioKeyValidator = vine.create({
  apiKey: vine.string().trim().minLength(8).maxLength(256),
})

/** GET /audio/voices?language= */
export const audioVoicesValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
})

/** PUT /audio/voices/:language: a voz escolhida, da lista do provedor. */
export const audioVoiceValidator = vine.create({
  voiceId: voiceId(),
  params: vine.object({ language: vine.enum(LANGUAGE_CODES) }),
})

/** O idioma na rota (DELETE /audio/voices/:language). */
export const audioVoiceParamsValidator = vine.create({
  params: vine.object({ language: vine.enum(LANGUAGE_CODES) }),
})
