import { AudioClipSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** Um áudio já gerado, do usuário. Ver AudioService. */
export default class AudioClip extends compose(AudioClipSchema, ownedByUser) {
  declare language: LanguageCode
}
