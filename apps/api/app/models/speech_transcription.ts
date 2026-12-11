import { SpeechTranscriptionSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import type { KeyOwner } from '#models/audio_generation'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** O registro de uma gravação transcrita no provedor (a gravação não fica). Ver TranscriptionService. */
export default class SpeechTranscription extends compose(SpeechTranscriptionSchema, ownedByUser) {
  declare language: LanguageCode
  declare keyOwner: KeyOwner
}
