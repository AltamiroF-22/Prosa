import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Cada resposta a um card. Guarda a resposta como o usuário deu, se ele
 * pediu ajuda e o antes/depois do degrau e da data, para dar para
 * reconstruir o histórico do card.
 */
export default class extends BaseSchema {
  protected tableName = 'attempts'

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
      table
        .integer('card_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('cards')
        .onDelete('CASCADE')
      table.string('language', 8).notNullable()

      table.string('answer', 16).notNullable()
      table.text('typed').nullable()
      table.boolean('help_used').notNullable().defaultTo(false)

      // Estado do FSRS antes da resposta: 0 = card novo. Conta as novas do dia.
      table.smallint('state_before').notNullable()
      table.smallint('step_before').notNullable()
      table.smallint('step_after').notNullable()
      table.timestamp('due_before').notNullable()
      table.timestamp('due_after').notNullable()
      table.integer('elapsed_ms').nullable()

      table.timestamp('created_at').notNullable()

      table.index(['user_id', 'language', 'created_at'])
      table.index(['card_id'])
      table.check("?? in ('limpo', 'travei', 'nao_lembrei')", ['answer'], 'attempts_answer_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
