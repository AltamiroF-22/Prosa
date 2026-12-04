import { AiCallSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

export type AiCallStatus = 'ok' | 'invalida' | 'erro' | 'recusada'

/** De quem era a chave: do usuário (sem limite do app) ou do app. */
export type AiKeyOwner = 'user' | 'app'

/** O registro de uma chamada à IA: tokens e custo. Ver SenseAnalysisService. */
export default class AiCall extends compose(AiCallSchema, ownedByUser) {
  declare language: LanguageCode
  declare status: AiCallStatus
  declare keyOwner: AiKeyOwner
}
