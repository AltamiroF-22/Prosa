import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A revisão deixou de ter lacuna: todo degrau pede produção escrita
 * (tradução ou transformação). Os exercícios de lacuna guardados saem.
 */
export default class extends BaseSchema {
  protected tableName = 'exercises'

  async up() {
    this.defer(async (db) => {
      await db.from(this.tableName).where('kind', 'lacuna').delete()
    })
    // o knex não preenche o nome da coluna num check de alterTable
    this.schema.raw('ALTER TABLE exercises DROP CONSTRAINT exercises_kind_check')
    this.schema.raw(
      "ALTER TABLE exercises ADD CONSTRAINT exercises_kind_check CHECK (kind in ('traducao', 'transformacao'))"
    )
  }

  async down() {
    this.schema.raw('ALTER TABLE exercises DROP CONSTRAINT exercises_kind_check')
    this.schema.raw(
      "ALTER TABLE exercises ADD CONSTRAINT exercises_kind_check CHECK (kind in ('traducao', 'transformacao', 'lacuna'))"
    )
  }
}
