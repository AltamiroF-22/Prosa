import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Um baralho por texto. Os cards entram nele pelas ocorrências marcadas
 * naquele texto: o card é um só por palavra, o baralho só agrupa.
 */
export default class extends BaseSchema {
  protected tableName = 'decks'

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
        .integer('text_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('texts')
        .onDelete('CASCADE')
        .unique()
      table.string('language', 8).notNullable()
      table.string('name', 200).notNullable()
      table.timestamp('archived_at').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.index(['user_id', 'language'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
