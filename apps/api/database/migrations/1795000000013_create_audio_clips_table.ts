import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * O áudio já gerado, um arquivo por usuário, texto e voz. A chave do
 * cache é o sha256 de (provedor, voz, modelo, idioma, texto): o mesmo
 * texto pedido de novo pelo mesmo usuário não chama o provedor. Cada
 * usuário só reaproveita o que é dele.
 */
export default class extends BaseSchema {
  protected tableName = 'audio_clips'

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

      table.string('cache_key', 64).notNullable()
      table.string('provider', 32).notNullable()
      table.string('voice_id', 64).notNullable()
      table.string('model', 64).notNullable()
      table.text('text').notNullable()
      // Caminho no Drive (disco ou bucket), com nome aleatório
      table.string('path', 255).notNullable()
      table.integer('chars').notNullable()

      table.timestamp('created_at').notNullable()

      table.unique(['user_id', 'cache_key'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
