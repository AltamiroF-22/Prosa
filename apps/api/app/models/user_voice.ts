import { UserVoiceSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** A voz gerada que o usuário escolheu para um idioma. Ver VoiceChoiceService. */
export default class UserVoice extends compose(UserVoiceSchema, ownedByUser) {
  declare language: LanguageCode
}
