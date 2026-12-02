import { AiCallSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

export type AiCallStatus = 'ok' | 'invalida' | 'erro' | 'recusada'

/** O registro de uma chamada à IA: tokens e custo. Ver SenseAnalysisService. */
export default class AiCall extends compose(AiCallSchema, ownedByUser) {
  declare language: LanguageCode
  declare status: AiCallStatus
}
