import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * O texto de uma fonte, guardado exatamente como foi colado: nunca
 * reescrito, simplificado ou corrigido. Os tokens não são guardados; são
 * calculados na hora (ver TextAnalyzer).
 */
export default class extends BaseSchema {
  protected tableName = 'texts'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table
        .integer('user_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table
        .integer('source_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('sources')
        .onDelete('CASCADE')
      table.string('language', 8).notNullable()
      table.text('body').notNullable()
      table.integer('word_count').notNullable().defaultTo(0)
      // % lido (0 a 100): só aumenta
      table.smallint('progress').notNullable().defaultTo(0)
      // % das palavras do texto que o usuário já tem como card no degrau ≥ 3
      table.smallint('coverage').notNullable().defaultTo(0)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.index(['source_id'])
      table.index(['user_id', 'language'])
      table.check('?? between 0 and 100', ['progress'], 'texts_progress_check')
      table.check('?? between 0 and 100', ['coverage'], 'texts_coverage_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
