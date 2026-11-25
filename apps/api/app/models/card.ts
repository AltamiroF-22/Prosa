import { CardSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import type { LanguageCode, Step } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'
import Lexeme from '#models/lexeme'
import Attempt from '#models/attempt'

export default class Card extends compose(CardSchema, ownedByUser) {
  declare language: LanguageCode
  declare step: Step

  @belongsTo(() => Lexeme)
  declare lexeme: BelongsTo<typeof Lexeme>

  @hasMany(() => Attempt)
  declare attempts: HasMany<typeof Attempt>
}
