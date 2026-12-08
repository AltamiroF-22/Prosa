import { AudioClipSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { column } from '@adonisjs/lucid/orm'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'
import type { CharAlignment } from '#services/audio/tts_provider'

/** Um áudio já gerado, do usuário. Ver AudioService. */
export default class AudioClip extends compose(AudioClipSchema, ownedByUser) {
  declare language: LanguageCode

  /** O tempo de cada caractere de `text`, em ms. Null: gerado sem o tempo. */
  @column({ prepare: (value: CharAlignment | null) => (value ? JSON.stringify(value) : null) })
  declare alignment: CharAlignment | null
}
