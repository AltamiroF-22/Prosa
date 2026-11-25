import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Onde um card foi marcado: o texto, a frase de origem e a posição exata
 * (char_start inclusivo, char_end exclusivo) no texto original. A mesma
 * palavra marcada em dois textos = um card, duas ocorrências.
 */
export default class extends BaseSchema {
  protected tableName = 'occurrences'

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
        .integer('card_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('cards')
        .onDelete('CASCADE')
      table
        .integer('text_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('texts')
        .onDelete('CASCADE')
      table.string('language', 8).notNullable()
      table.text('sentence').notNullable()
      table.integer('char_start').notNullable()
      table.integer('char_end').notNullable()

      table.timestamp('created_at').notNullable()

      // Marcar duas vezes o mesmo lugar não duplica
      table.unique(['text_id', 'card_id', 'char_start', 'char_end'])
      table.index(['card_id'])
      table.check('?? < ??', ['char_start', 'char_end'], 'occurrences_range_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
