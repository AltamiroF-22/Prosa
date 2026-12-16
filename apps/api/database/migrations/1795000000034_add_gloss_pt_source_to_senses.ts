import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * De onde veio o significado em português de cada sentido (VUL-45):
 * - `ia`: gerado pela IA na primeira vez que alguém precisou, e guardado
 *   para todos (o dicionário é compartilhado);
 * - `admin`: escrito ou corrigido pelo admin (`node ace senses:gloss-pt`).
 *
 * Nulo: sem `gloss_pt`, ou escrito à mão antes desta coluna. Os que já têm vieram da análise
 * de sentidos (o sentido novo criado pela IA): ficam `ia`.
 */
export default class extends BaseSchema {
  protected tableName = 'senses'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('gloss_pt_source', 16).nullable()
    })
    this.defer(async (db) => {
      await db.from(this.tableName).whereNotNull('gloss_pt').update({ gloss_pt_source: 'ia' })
    })
    this.schema.raw(
      `ALTER TABLE ${this.tableName} ADD CONSTRAINT senses_gloss_pt_source_check ` +
        `CHECK (gloss_pt_source IN ('ia', 'admin'))`
    )
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropChecks(['senses_gloss_pt_source_check'])
      table.dropColumn('gloss_pt_source')
    })
  }
}
