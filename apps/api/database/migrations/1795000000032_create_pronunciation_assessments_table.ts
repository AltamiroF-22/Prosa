import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A nota de pronúncia (VUL-40).
 *
 * `pronunciation_assessments`: cada gravação avaliada num provedor: quem
 * pediu, com a chave de quem (`user` ou `app`), quantos ms de áudio e o
 * custo estimado. O limite do dia por usuário e o teto do mês somam só
 * `key_owner = 'app'`. Nem a gravação nem a nota ficam guardadas: a nota é
 * só retorno na hora e não muda a data do card.
 */
export default class extends BaseSchema {
  protected tableName = 'pronunciation_assessments'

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

      table.string('provider', 32).notNullable()
      table.string('key_owner', 8).notNullable()
      table.string('model', 64).notNullable()
      table.integer('duration_ms').notNullable()
      table.decimal('cost_usd', 10, 5).notNullable()

      table.timestamp('created_at').notNullable()

      table.index(['user_id', 'key_owner', 'created_at'])
      table.index(['key_owner', 'created_at'])
      table.check(
        "?? in ('user', 'app')",
        ['key_owner'],
        'pronunciation_assessments_key_owner_check'
      )
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
