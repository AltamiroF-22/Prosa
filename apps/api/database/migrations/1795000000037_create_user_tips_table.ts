import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * As dicas dos primeiros passos que a pessoa já viu ou pulou (VUL-51): uma
 * linha por (usuário, dica). Guardadas no servidor para não voltarem em outro
 * aparelho.
 *
 * Não tem `language`: a dica é da pessoa, não de um idioma (ela aprende a
 * marcar uma vez só). `seen_at` vem do Clock.
 */
export default class extends BaseSchema {
  protected tableName = 'user_tips'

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
      table.string('tip', 32).notNullable()
      table.timestamp('seen_at').notNullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').notNullable()

      table.unique(['user_id', 'tip'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
