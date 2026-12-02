import { OccurrenceSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import type { LanguageCode, OccurrenceStatus } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'
import Card from '#models/card'
import Sense from '#models/sense'
import Text from '#models/text'

/**
 * Onde um card foi marcado, e em que sentido a palavra foi usada ali.
 * Ver a migration 1795000000017 para o significado de cada campo.
 */
export default class Occurrence extends compose(OccurrenceSchema, ownedByUser) {
  declare language: LanguageCode
  declare status: OccurrenceStatus
  declare senseChosenBy: 'ia' | 'usuario' | null

  @belongsTo(() => Card)
  declare card: BelongsTo<typeof Card>

  @belongsTo(() => Sense)
  declare sense: BelongsTo<typeof Sense>

  @belongsTo(() => Text)
  declare text: BelongsTo<typeof Text>
}
