import { CardSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import { belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'
import Lexeme from '#models/lexeme'
import Sense from '#models/sense'
import Note from '#models/note'
import Occurrence from '#models/occurrence'

/**
 * Card de uma palavra NUM SENTIDO: o que o leitor, o baralho e o "já sei"
 * enxergam. A revisão é dos cards das frases dele (Note → ReviewCard).
 * `senseId` nulo = "sentido a definir"; `archivedAt` preenchido = saiu da
 * fila, mas mantém o histórico; `knownAt` preenchido = a pessoa já sabe
 * este sentido (também fora da fila).
 */
export default class Card extends compose(CardSchema, ownedByUser) {
  declare language: LanguageCode

  @belongsTo(() => Lexeme)
  declare lexeme: BelongsTo<typeof Lexeme>

  @belongsTo(() => Sense)
  declare sense: BelongsTo<typeof Sense>

  @hasMany(() => Note)
  declare notes: HasMany<typeof Note>

  @hasMany(() => Occurrence)
  declare occurrences: HasMany<typeof Occurrence>

  get archived() {
    return this.archivedAt !== null
  }

  /** "Já sei" neste sentido: fora da fila, com o histórico. */
  get known() {
    // um card recém-criado tem knownAt undefined, não null
    return Boolean(this.knownAt)
  }
}
