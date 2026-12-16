import { UserLanguageSettingSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { column } from '@adonisjs/lucid/orm'
import type { LanguageCode, LanguageLevel, ScaffoldChoices } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/**
 * A configuração de um idioma do usuário (ver LanguageSettingsService). Sem
 * linha, valem os padrões do LanguageAdapter.
 */
export default class UserLanguageSetting extends compose(UserLanguageSettingSchema, ownedByUser) {
  declare language: LanguageCode
  declare level: LanguageLevel | null
  /** Nulo: o padrão do nível. */
  declare newPerDay: number | null

  /** Só os andaimes trocados à mão. */
  @column({ prepare: (value: ScaffoldChoices) => JSON.stringify(value ?? {}) })
  declare scaffolds: ScaffoldChoices
}
