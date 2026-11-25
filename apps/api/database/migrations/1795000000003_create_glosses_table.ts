import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Significados de um lexema. `language` é o idioma do lexema; `lang` é o
 * idioma em que a definição está escrita (en ou pt). `source` diz de onde
 * veio (ex.: cc-cedict), para cada importação substituir só o que é dela.
 */
export default class extends BaseSchema {
  protected tableName = 'glosses'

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
      table.string('lang', 8).notNullable()
      table.text('definition').notNullable()
      table.string('source', 32).notNullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.index(['lexeme_id', 'lang'])
      table.check("?? in ('en', 'pt')", ['lang'], 'glosses_lang_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
