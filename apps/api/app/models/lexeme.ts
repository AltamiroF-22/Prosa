import { LexemeSchema } from '#database/schema'
import { hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import type { LanguageCode, LexemeKind } from '@prosa/shared'
import LexemeReading from '#models/lexeme_reading'
import Gloss from '#models/gloss'

/**
 * Entrada do dicionário compartilhado. Não pertence a nenhum usuário.
 */
export default class Lexeme extends LexemeSchema {
  declare language: LanguageCode
  declare kind: LexemeKind

  @hasMany(() => LexemeReading)
  declare readings: HasMany<typeof LexemeReading>

  @hasMany(() => Gloss)
  declare glosses: HasMany<typeof Gloss>
}
