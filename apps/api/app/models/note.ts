import { NoteSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'
import Card from '#models/card'
import Occurrence from '#models/occurrence'
import ReviewCard from '#models/review_card'

/**
 * gerando: esperando a IA escrever os cards; pronta; sem_ia: a IA não estava
 * disponível ou falhou (a nota fica só com o card de criar).
 */
export type NoteStatus = 'gerando' | 'pronta' | 'sem_ia'

/**
 * Uma frase marcada num sentido: o card do sentido mais a frase. Ela vira
 * vários cards (ReviewCard), um por coisa a treinar. Ver NoteService.
 */
export default class Note extends compose(NoteSchema, ownedByUser) {
  declare language: LanguageCode
  declare status: NoteStatus

  @belongsTo(() => Card)
  declare card: BelongsTo<typeof Card>

  @belongsTo(() => Occurrence)
  declare occurrence: BelongsTo<typeof Occurrence>

  @hasMany(() => ReviewCard)
  declare reviewCards: HasMany<typeof ReviewCard>
}
