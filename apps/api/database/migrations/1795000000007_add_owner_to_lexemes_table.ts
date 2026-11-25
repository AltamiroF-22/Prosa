import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Lexema do usuário: palavra ou trecho marcado que não existe no dicionário
 * compartilhado. owner_user_id nulo = dicionário compartilhado (só o admin
 * altera); preenchido = só o dono enxerga.
 *
 * A unicidade de (language, term, sense) vira duas: uma no dicionário
 * compartilhado e outra por dono.
 */
export default class extends BaseSchema {
  protected tableName = 'lexemes'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table
        .integer('owner_user_id')
        .nullable()
        .unsigned()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table.dropUnique(['language', 'term', 'sense'])
      table.index(['owner_user_id'])
    })

    this.schema.raw(
      'CREATE UNIQUE INDEX lexemes_shared_unique ON lexemes (language, term, sense) WHERE owner_user_id IS NULL'
    )
    this.schema.raw(
      'CREATE UNIQUE INDEX lexemes_owned_unique ON lexemes (owner_user_id, language, term, sense) WHERE owner_user_id IS NOT NULL'
    )
    // Busca de palavra sem diferença de maiúsculas (The = the)
    this.schema.raw('CREATE INDEX lexemes_language_lower_term ON lexemes (language, lower(term))')
  }

  async down() {
    this.schema.raw('DROP INDEX IF EXISTS lexemes_language_lower_term')
    this.schema.raw('DROP INDEX IF EXISTS lexemes_owned_unique')
    this.schema.raw('DROP INDEX IF EXISTS lexemes_shared_unique')
    this.schema.alterTable(this.tableName, (table) => {
      table.dropIndex(['owner_user_id'])
      table.dropColumn('owner_user_id')
      table.unique(['language', 'term', 'sense'])
    })
  }
}
