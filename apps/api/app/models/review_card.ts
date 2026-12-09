import { ReviewCardSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import type { LanguageCode, ReviewCardKind, SentenceChange } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'
import Attempt from '#models/attempt'
import Note from '#models/note'

/**
 * Um card da frase: treina UMA coisa (traduzir, uma mudança, criar) e tem o
 * próprio estado do FSRS. O enunciado e a referência foram escritos ao
 * criar o card.
 */
export default class ReviewCard extends compose(ReviewCardSchema, ownedByUser) {
  declare language: LanguageCode
  declare kind: ReviewCardKind
  declare change: SentenceChange | null

  @belongsTo(() => Note)
  declare note: BelongsTo<typeof Note>

  @hasMany(() => Attempt)
  declare attempts: HasMany<typeof Attempt>
}
