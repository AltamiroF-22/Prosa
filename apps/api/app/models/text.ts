import { TextSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { belongsTo, hasOne } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasOne } from '@adonisjs/lucid/types/relations'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'
import Source from '#models/source'
import Deck from '#models/deck'

export default class Text extends compose(TextSchema, ownedByUser) {
  declare language: LanguageCode

  @belongsTo(() => Source)
  declare source: BelongsTo<typeof Source>

  @hasOne(() => Deck)
  declare deck: HasOne<typeof Deck>
}
