import { PronunciationAssessmentSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import type { KeyOwner } from '#models/audio_generation'
import { ownedByUser } from '#models/mixins/owned_by_user'

/**
 * O registro de uma gravação avaliada no provedor (nem a gravação nem a
 * nota ficam). Ver PronunciationService.
 */
export default class PronunciationAssessment extends compose(
  PronunciationAssessmentSchema,
  ownedByUser
) {
  declare language: LanguageCode
  declare keyOwner: KeyOwner
}
