import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * De quem era a chave de cada chamada à IA: do usuário (`user`, sem
 * limite do app) ou do app (`app`). Os limites de gasto somam só `app`.
 * As chamadas antigas foram todas com a chave do app.
 */
export default class extends BaseSchema {
  protected tableName = 'ai_calls'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('key_owner', 8).notNullable().defaultTo('app')
    })
    // o knex não preenche o nome da coluna num check dentro de alterTable
    this.schema.raw(
      "ALTER TABLE ai_calls ADD CONSTRAINT ai_calls_key_owner_check CHECK (key_owner in ('user', 'app'))"
    )
  }

  async down() {
    this.schema.raw('ALTER TABLE ai_calls DROP CONSTRAINT ai_calls_key_owner_check')
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('key_owner')
    })
  }
}
