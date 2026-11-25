import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Configuração de cada usuário por idioma. Sem linha aqui, valem os
 * padrões do LanguageAdapter (ex.: novas por dia).
 */
export default class extends BaseSchema {
  protected tableName = 'user_language_settings'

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
      table.integer('new_per_day').notNullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.unique(['user_id', 'language'])
      table.check('?? between 0 and 500', ['new_per_day'], 'uls_new_per_day_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
