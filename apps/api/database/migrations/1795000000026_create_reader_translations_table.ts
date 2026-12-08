import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * As traduções que a IA fez a pedido no menu do leitor, guardadas para não
 * pagar duas vezes:
 * - `palavra`: a palavra (ou o trecho) no sentido da frase. A chave é o
 *   sha256 da frase com a posição do termo nela: a mesma palavra em outra
 *   frase pode ter outro sentido ("like" gostar, "like" como);
 * - `frase`: a frase inteira. A chave é o sha256 da frase.
 *
 * A frase entra em NFC e sem espaços nas pontas. Vale em qualquer texto do
 * usuário, e cada usuário só reaproveita o que é dele (o texto colado é
 * privado).
 */
export default class extends BaseSchema {
  protected tableName = 'reader_translations'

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

      table.string('scope', 8).notNullable()
      table.string('cache_key', 64).notNullable()
      table.text('sentence').notNullable()
      // a palavra ou o trecho; null numa tradução da frase
      table.text('term').nullable()
      table.text('translation').notNullable()
      table.string('provider', 32).notNullable()
      table.string('model', 64).notNullable()

      table.timestamp('created_at').notNullable()

      table.unique(['user_id', 'language', 'scope', 'cache_key'])
      table.check("?? in ('palavra', 'frase')", ['scope'], 'reader_translations_scope_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
