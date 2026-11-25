import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * De onde veio o material: o que o usuário colou. Privado de quem colou.
 */
export default class extends BaseSchema {
  protected tableName = 'sources'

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
      table.string('title', 200).notNullable()
      table.string('kind', 16).notNullable()
      table.string('url', 2048).nullable()
      table.string('author', 200).nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.index(['user_id', 'language', 'created_at'])
      table.check("?? in ('texto', 'conversa', 'legenda')", ['kind'], 'sources_kind_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
