import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * "Já sei (neste sentido)" (VUL-14). O saber é do SENTIDO, não da palavra
 * solta: "like" (gostar) sabido não faz "like" (parecido) sabido.
 *
 * - `occurrences.known`: a pessoa disse "já sei" NESTA marca. É por ela que
 *   o sentido certo chega ao card: a análise do sentido (IA ou escolha à
 *   mão) põe a marca no card do sentido, e ele fica sabido.
 * - `cards.known_at`: o card do sentido está sabido. Sai da fila (como o
 *   arquivado) e mantém o histórico. É recalculado pelo OccurrenceService a
 *   partir das marcas: sabido quando tem alguma marca `known` (no card "a
 *   definir", só quando todas são `known`, porque ali o sentido ainda não
 *   é conhecido).
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('cards', (table) => {
      table.timestamp('known_at').nullable()
    })
    this.schema.alterTable('occurrences', (table) => {
      table.boolean('known').notNullable().defaultTo(false)
    })
  }

  async down() {
    this.schema.alterTable('occurrences', (table) => {
      table.dropColumn('known')
    })
    this.schema.alterTable('cards', (table) => {
      table.dropColumn('known_at')
    })
  }
}
