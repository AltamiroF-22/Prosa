import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A IA sugere a resposta, a pessoa confirma (VUL-37). A correção destaca um
 * dos três botões; quem escolhe continua sendo a pessoa, e a data é do FSRS
 * pela escolhida. A tentativa guarda a sugerida ao lado da escolhida
 * (`answer`), para ver quando as duas discordam. Nula: não houve sugestão
 * (nada digitado, sem IA).
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('attempts', (table) => {
      table.string('suggested_answer', 16).nullable()
    })
    // o knex não preenche o nome da coluna num check de alterTable
    this.schema.raw(
      "ALTER TABLE attempts ADD CONSTRAINT attempts_suggested_answer_check CHECK (suggested_answer IN ('limpo', 'travei', 'nao_lembrei'))"
    )
  }

  async down() {
    this.schema.raw('ALTER TABLE attempts DROP CONSTRAINT attempts_suggested_answer_check')
    this.schema.alterTable('attempts', (table) => {
      table.dropColumn('suggested_answer')
    })
  }
}
