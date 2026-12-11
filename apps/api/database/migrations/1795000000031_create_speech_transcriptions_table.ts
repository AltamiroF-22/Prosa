import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Responder falando (VUL-38).
 *
 * - `speech_transcriptions`: cada gravação transcrita num provedor: quem
 *   pediu, com a chave de quem (`user` ou `app`), quantos ms de áudio e o
 *   custo estimado. O limite do dia por usuário e o teto do mês somam só
 *   `key_owner = 'app'`. A gravação em si não é guardada em lugar nenhum.
 * - `attempts.spoken`: a resposta foi falada; `typed` guarda o que o app
 *   entendeu (a transcrição), como se a pessoa tivesse escrito.
 */
export default class extends BaseSchema {
  protected tableName = 'speech_transcriptions'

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
      table.check("?? in ('user', 'app')", ['key_owner'], 'speech_transcriptions_key_owner_check')
    })

    this.schema.alterTable('attempts', (table) => {
      table.boolean('spoken').notNullable().defaultTo(false)
    })
  }

  async down() {
    this.schema.alterTable('attempts', (table) => {
      table.dropColumn('spoken')
    })
    this.schema.dropTable(this.tableName)
  }
}
