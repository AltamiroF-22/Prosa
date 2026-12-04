import { UserAiSettingSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** A IA que o usuário escolheu. Ver AiKeyService. */
export default class UserAiSetting extends compose(UserAiSettingSchema, ownedByUser) {}
