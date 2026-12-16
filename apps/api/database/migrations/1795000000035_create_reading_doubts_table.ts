import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * O sinal de dúvida do pinyin sobre o texto (VUL-46).
 *
 * A pessoa pediu a leitura de um caractere que o app já escondia (tocou na
 * palavra): a leitura dele volta a aparecer até `until`, ou até a próxima
 * revisão boa de uma palavra com ele. Um por (usuário, idioma, caractere,
 * leitura): pedir de novo só estica o prazo.
 *
 * `created_at` vem do Clock (o "agora" dos testes).
 */
export default class extends BaseSchema {
  protected tableName = 'reading_doubts'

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
      table.string('language', 8).notNullable()
      table.string('character', 8).notNullable()
      table.string('reading', 16).notNullable()
      table.timestamp('until').notNullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').notNullable()

      table.unique(['user_id', 'language', 'character', 'reading'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
