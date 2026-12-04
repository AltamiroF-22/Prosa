import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Os exercícios que a IA gerou para os cards (degraus 2 a 4): uma frase
 * nova a cada aparição. Cada um serve uma vez: a resposta do card marca
 * `used_at`, e a próxima aparição pede outro. Os que não precisam de IA
 * (reconhecer, ditado, produção livre e os da frase de origem) não ficam aqui.
 */
export default class extends BaseSchema {
  protected tableName = 'exercises'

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
        .integer('card_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('cards')
        .onDelete('CASCADE')
      table.smallint('step').notNullable()
      table.string('kind', 16).notNullable()
      table.string('instruction', 120).notNullable()
      table.text('prompt').notNullable()
      table.text('reference').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('used_at').nullable()

      table.index(['card_id', 'step'])
      table.check("?? in ('traducao', 'transformacao', 'lacuna')", ['kind'], 'exercises_kind_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
