import { AudioGenerationSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** De quem é a chave que pagou a geração. */
export type KeyOwner = 'user' | 'app'

/** O registro de uma geração no provedor. Ver AudioService. */
export default class AudioGeneration extends compose(AudioGenerationSchema, ownedByUser) {
  declare language: LanguageCode
  declare keyOwner: KeyOwner
}
