import vine from '@vinejs/vine'

/** PUT /ai/provider: a IA escolhida. */
export const aiProviderValidator = vine.create({
  provider: vine.string().trim().minLength(1).maxLength(32),
})

/** PUT /ai/keys/:provider: a chave que o usuário trouxe. */
export const aiKeyValidator = vine.create({
  apiKey: vine.string().trim().minLength(8).maxLength(512),
})
