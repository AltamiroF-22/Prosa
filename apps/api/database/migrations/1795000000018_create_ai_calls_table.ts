import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Cada chamada a um provedor de IA: quem, para quê, quantos tokens e o
 * custo estimado. O limite do dia por usuário e o teto do mês somam
 * `cost_usd` daqui (mesmo esquema do áudio). Registra também as chamadas
 * que falharam ou vieram inválidas, porque elas também custam.
 */
export default class extends BaseSchema {
  protected tableName = 'ai_calls'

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
        .integer('text_id')
        .nullable()
        .unsigned()
        .references('id')
        .inTable('texts')
        .onDelete('SET NULL')

      table.string('provider', 32).notNullable()
      table.string('model', 64).notNullable()
      table.string('purpose', 32).notNullable()
      // Quantas marcas foram no lote
      table.integer('items').notNullable().defaultTo(0)
      table.string('status', 16).notNullable()
      table.integer('input_tokens').notNullable().defaultTo(0)
      table.integer('output_tokens').notNullable().defaultTo(0)
      table.decimal('cost_usd', 12, 6).notNullable().defaultTo(0)

      table.timestamp('created_at').notNullable()

      table.index(['user_id', 'created_at'])
      table.index(['created_at'])
      table.check(
        "?? in ('ok', 'invalida', 'erro', 'recusada')",
        ['status'],
        'ai_calls_status_check'
      )
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
