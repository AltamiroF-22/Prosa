import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A voz gerada que cada usuário escolheu, por idioma e provedor (tela
 * Configurações). Sem linha aqui, vale a voz padrão do app
 * (config/audio.ts). O nome fica guardado para a tela mostrar a escolha
 * mesmo quando a lista do provedor não vem.
 */
export default class extends BaseSchema {
  protected tableName = 'user_voices'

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
      table.string('voice_id', 64).notNullable()
      table.string('voice_name', 255).notNullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').notNullable()

      table.unique(['user_id', 'language', 'provider'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
