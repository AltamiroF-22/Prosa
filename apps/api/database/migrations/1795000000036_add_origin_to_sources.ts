import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * De onde veio o texto da fonte (VUL-50): `colado` pela pessoa (o de sempre)
 * ou escrito pela IA no nível dela (`ia`).
 */
export default class extends BaseSchema {
  protected tableName = 'sources'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('origin', 8).notNullable().defaultTo('colado')
    })
    this.schema.raw(
      `ALTER TABLE ${this.tableName} ADD CONSTRAINT sources_origin_check ` +
        `CHECK (origin IN ('colado', 'ia'))`
    )
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropChecks(['sources_origin_check'])
      table.dropColumn('origin')
    })
  }
}
