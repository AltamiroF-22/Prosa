import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Leituras de um lexema: IPA no inglês, pinyin com tom no mandarim.
 * Uma palavra pode ter várias (了: le e liǎo); uma delas é a principal.
 */
export default class extends BaseSchema {
  protected tableName = 'lexeme_readings'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table
        .integer('lexeme_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('lexemes')
        .onDelete('CASCADE')
      table.string('language', 8).notNullable()
      table.string('reading', 128).notNullable()
      table.boolean('is_primary').notNullable().defaultTo(false)

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.unique(['lexeme_id', 'reading'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
