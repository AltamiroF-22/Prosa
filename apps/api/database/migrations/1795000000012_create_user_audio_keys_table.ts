import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A chave de voz que o próprio usuário trouxe (BYOK), uma por provedor.
 * Guardada cifrada com a APP_KEY; só o servidor a lê, e o front vê só os
 * 4 últimos caracteres (`key_suffix`). Não tem `language`: a mesma chave serve para
 * todos os idiomas.
 */
export default class extends BaseSchema {
  protected tableName = 'user_audio_keys'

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
      table.string('provider', 32).notNullable()
      table.text('api_key_encrypted').notNullable()
      table.string('key_suffix', 4).notNullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').notNullable()

      table.unique(['user_id', 'provider'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
