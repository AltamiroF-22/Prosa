import { UserLanguageSettingSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

export default class UserLanguageSetting extends compose(UserLanguageSettingSchema, ownedByUser) {
  declare language: LanguageCode
}
