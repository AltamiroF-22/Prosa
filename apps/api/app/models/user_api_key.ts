import { UserApiKeySchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { ownedByUser } from '#models/mixins/owned_by_user'

/**
 * Uma chave que o usuário trouxe (voz ou IA), cifrada. Nunca sai inteira
 * da API: a tela vê só os 4 últimos caracteres (`keySuffix`) (ver ApiKeyStore).
 */
export default class UserApiKey extends compose(UserApiKeySchema, ownedByUser) {}
