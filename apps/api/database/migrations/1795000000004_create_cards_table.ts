import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Card de estudo de um usuário para um lexema.
 *
 * Duas coisas separadas convivem aqui:
 * - o DEGRAU (step, 1 a 6): qual exercício o card pede;
 * - o estado do FSRS (due, stability… ): quando o card volta. As colunas
 *   espelham o card do ts-fsrs 6 (modelo FSRS-7).
 */
export default class extends BaseSchema {
  protected tableName = 'cards'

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
        .integer('lexeme_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('lexemes')
        .onDelete('CASCADE')
      table.string('language', 8).notNullable()

      table.smallint('step').notNullable().defaultTo(1)

      // Estado do FSRS
      table.timestamp('due').notNullable()
      table.double('stability').notNullable().defaultTo(0)
      table.double('stability_fast').notNullable().defaultTo(0)
      table.double('difficulty').notNullable().defaultTo(0)
      table.integer('reps').notNullable().defaultTo(0)
      table.integer('lapses').notNullable().defaultTo(0)
      // 0 New, 1 Learning, 2 Review, 3 Relearning
      table.smallint('state').notNullable().defaultTo(0)
      table.string('schedule_status', 16).notNullable().defaultTo('new')
      table.double('scheduled_days').notNullable().defaultTo(0)
      table.integer('learning_step').notNullable().defaultTo(0)
      table.timestamp('last_review').nullable()

      // Quantas vezes o usuário pediu ajuda (tradução, pinyin, significado)
      table.integer('help_reveals').notNullable().defaultTo(0)
      // Frase de origem do card. Na etapa 2 o exemplo passa a vir das ocorrências.
      table.text('example').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.unique(['user_id', 'lexeme_id'])
      table.index(['user_id', 'language', 'due'])
      table.check('?? between 1 and 6', ['step'], 'cards_step_check')
      table.check('?? between 0 and 3', ['state'], 'cards_state_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
