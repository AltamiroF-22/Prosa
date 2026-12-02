import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Cada chamada que gerou áudio num provedor: quem pediu, com a chave de
 * quem (`user` ou `app`), quantos caracteres e o custo estimado. O
 * limite do dia por usuário e o teto do mês somam só `key_owner = 'app'`.
 * Áudio que veio do cache não entra aqui.
 */
export default class extends BaseSchema {
  protected tableName = 'audio_generations'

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
      table
        .integer('audio_clip_id')
        .nullable()
        .unsigned()
        .references('id')
        .inTable('audio_clips')
        .onDelete('SET NULL')

      table.string('provider', 32).notNullable()
      table.string('key_owner', 8).notNullable()
      table.string('voice_id', 64).notNullable()
      table.string('model', 64).notNullable()
      table.integer('chars').notNullable()
      table.decimal('cost_usd', 10, 5).notNullable()

      table.timestamp('created_at').notNullable()

      table.index(['user_id', 'key_owner', 'created_at'])
      table.index(['key_owner', 'created_at'])
      table.check("?? in ('user', 'app')", ['key_owner'], 'audio_generations_key_owner_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
