import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * O nível por idioma e os andaimes do modo iniciante (VUL-44).
 *
 * - `level`: iniciante, intermediário ou avançado. Nulo: a pessoa ainda não
 *   respondeu "Quanto você já sabe?" (valem os padrões de UNSET_LEVEL).
 * - `scaffolds`: só os andaimes trocados à mão (`{ pecas: false }`); o resto
 *   segue o padrão do nível (`activeScaffolds`, no shared).
 * - `new_per_day` passa a aceitar nulo: o padrão do nível (o iniciante tem
 *   um limite menor). Antes ele era sempre escolhido.
 */
export default class extends BaseSchema {
  protected tableName = 'user_language_settings'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('level', 16).nullable()
      table.jsonb('scaffolds').notNullable().defaultTo('{}')
      table.integer('new_per_day').nullable().alter()
    })
    this.schema.raw(
      `ALTER TABLE ${this.tableName} ADD CONSTRAINT uls_level_check ` +
        `CHECK (level IN ('iniciante', 'intermediario', 'avancado'))`
    )
  }

  async down() {
    this.schema.raw(`DELETE FROM ${this.tableName} WHERE new_per_day IS NULL`)
    this.schema.alterTable(this.tableName, (table) => {
      table.dropChecks(['uls_level_check'])
      table.dropColumn('level')
      table.dropColumn('scaffolds')
      table.integer('new_per_day').notNullable().alter()
    })
  }
}
