import { SourceSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import type { LanguageCode, SourceKind, SourceOrigin } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'
import Text from '#models/text'

export default class Source extends compose(SourceSchema, ownedByUser) {
  declare language: LanguageCode
  declare kind: SourceKind
  declare origin: SourceOrigin

  @hasMany(() => Text)
  declare texts: HasMany<typeof Text>
}
