import { OccurrenceSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'
import Card from '#models/card'

export default class Occurrence extends compose(OccurrenceSchema, ownedByUser) {
  declare language: LanguageCode

  @belongsTo(() => Card)
  declare card: BelongsTo<typeof Card>
}
