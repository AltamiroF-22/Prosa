import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * As frases que a IA traduziu para o português, a pedido (menu do leitor).
 * A chave é o sha256 da frase (NFC, sem espaços nas pontas) no idioma: a
 * mesma frase pedida de novo, neste ou em outro texto, não paga outra vez.
 * Cada usuário só reaproveita o que é dele (o texto colado é privado).
 */
export default class extends BaseSchema {
  protected tableName = 'sentence_translations'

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

      table.string('sentence_hash', 64).notNullable()
      table.text('sentence').notNullable()
      table.text('translation').notNullable()
      table.string('provider', 32).notNullable()
      table.string('model', 64).notNullable()

      table.timestamp('created_at').notNullable()

      table.unique(['user_id', 'language', 'sentence_hash'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
