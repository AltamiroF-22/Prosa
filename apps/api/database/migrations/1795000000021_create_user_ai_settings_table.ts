import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A IA que o usuário escolheu (tela Configurações): `anthropic` ou
 * `openai`. Sem linha aqui, vale a primeira da ordem do app. Não tem
 * `language`: a escolha vale para todos os idiomas.
 */
export default class extends BaseSchema {
  protected tableName = 'user_ai_settings'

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
        .unique()
      table.string('provider', 32).notNullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').notNullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
