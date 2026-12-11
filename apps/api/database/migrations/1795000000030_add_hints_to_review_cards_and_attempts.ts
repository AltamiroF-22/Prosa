import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Dicas aos poucos antes da resposta (VUL-36).
 *
 * - `review_cards.grammar_hint`: a pista de gramática ("o passado de go é
 *   irregular"), escrita pela IA junto com a referência. Nula: sem pista.
 * - `review_cards.term_in_reference`: a palavra do card como entra na
 *   referência ("went" para "go"), para a dica da palavra.
 *
 * As outras dicas (o começo, a palavra) saem da referência na hora, sem IA.
 *
 * - `attempts.hints_used`: até que dica a pessoa foi (0 a 3) antes de
 *   responder. Toda dica conta como ajuda (`help_used`).
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('review_cards', (table) => {
      table.text('grammar_hint').nullable()
      table.string('term_in_reference', 200).nullable()
    })
    this.schema.alterTable('attempts', (table) => {
      table.smallint('hints_used').notNullable().defaultTo(0)
    })
    // o knex não preenche o nome da coluna num check de alterTable
    this.schema.raw(
      'ALTER TABLE attempts ADD CONSTRAINT attempts_hints_used_check CHECK (hints_used BETWEEN 0 AND 3)'
    )
  }

  async down() {
    this.schema.raw('ALTER TABLE attempts DROP CONSTRAINT attempts_hints_used_check')
    this.schema.alterTable('attempts', (table) => {
      table.dropColumn('hints_used')
    })
    this.schema.alterTable('review_cards', (table) => {
      table.dropColumn('grammar_hint')
      table.dropColumn('term_in_reference')
    })
  }
}
