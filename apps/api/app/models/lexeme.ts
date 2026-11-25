import { LexemeSchema } from '#database/schema'
import { hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import type { ModelAdapterOptions } from '@adonisjs/lucid/types/model'
import type { LanguageCode, LexemeKind } from '@prosa/shared'
import type { Owner } from '#models/mixins/owned_by_user'
import LexemeReading from '#models/lexeme_reading'
import Gloss from '#models/gloss'

/**
 * Entrada do dicionário. Sem dono (owner_user_id nulo) é do dicionário
 * compartilhado, que só o admin altera; com dono, é um lexema que o
 * usuário criou ao marcar algo que o dicionário não tem, e só ele enxerga.
 */
export default class Lexeme extends LexemeSchema {
  declare language: LanguageCode
  declare kind: LexemeKind

  @hasMany(() => LexemeReading)
  declare readings: HasMany<typeof LexemeReading>

  @hasMany(() => Gloss)
  declare glosses: HasMany<typeof Gloss>

  /**
   * O único lugar que decide quais lexemas um usuário enxerga: os do
   * dicionário compartilhado e os dele. Toda busca de lexema em nome de um
   * usuário parte daqui.
   */
  static visibleTo(user: Owner, options?: ModelAdapterOptions) {
    return this.query(options).where((query) =>
      query.whereNull('lexemes.owner_user_id').orWhere('lexemes.owner_user_id', user.id)
    )
  }

  get isShared() {
    return this.ownerUserId === null
  }
}
