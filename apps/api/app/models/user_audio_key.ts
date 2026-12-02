import { UserAudioKeySchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { ownedByUser } from '#models/mixins/owned_by_user'

/**
 * A chave de voz que o usuário trouxe, cifrada. Nunca sai inteira da API:
 * a tela vê só os 4 últimos caracteres (`keySuffix`) (ver AudioKeyService).
 */
export default class UserAudioKey extends compose(UserAudioKeySchema, ownedByUser) {}
