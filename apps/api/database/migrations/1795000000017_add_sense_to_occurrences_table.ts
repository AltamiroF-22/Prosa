import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A ocorrência diz em que sentido a palavra foi usada naquele texto.
 *
 * - `status`: `analisando` (esperando a IA), `resolvida` (tem sentido) ou
 *   `sem_analise` (sem IA, ou a IA falhou: o usuário escolhe). As
 *   ocorrências que já existiam viram `sem_analise`.
 * - `sense_chosen_by`: `ia` ou `usuario`. A escolha do usuário sempre vence:
 *   a IA nunca troca um sentido escolhido por ele.
 * - O resto vem da análise da IA, para o painel da marca: forma de
 *   dicionário, leitura, explicação em contexto (pt e en), registro e um
 *   trecho sugerido maior, que nunca é aplicado sem o usuário aceitar.
 * - O mesmo lugar do texto só pode ser marcado uma vez (antes a regra
 *   incluía o card, que agora muda quando o sentido muda).
 */
export default class extends BaseSchema {
  protected tableName = 'occurrences'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table
        .integer('sense_id')
        .nullable()
        .unsigned()
        .references('id')
        .inTable('senses')
        .onDelete('SET NULL')
      table.string('status', 16).notNullable().defaultTo('sem_analise')
      table.string('sense_chosen_by', 8).nullable()
      table.string('reading', 64).nullable()
      table.string('dictionary_form', 128).nullable()
      table.text('explanation_pt').nullable()
      table.text('explanation_en').nullable()
      table.string('register', 32).nullable()
      table.integer('suggested_start').nullable()
      table.integer('suggested_end').nullable()
      table.smallint('analysis_attempts').notNullable().defaultTo(0)

      table.dropUnique(['text_id', 'card_id', 'char_start', 'char_end'])
      table.unique(['text_id', 'char_start', 'char_end'])
      table.index(['user_id', 'status'])
      table.index(['text_id', 'status'])
    })

    // No alterTable, o knex não preenche o nome da coluna num check: vai à mão
    this.schema.raw(
      "ALTER TABLE occurrences ADD CONSTRAINT occurrences_status_check CHECK (status IN ('analisando', 'resolvida', 'sem_analise'))"
    )
    this.schema.raw(
      "ALTER TABLE occurrences ADD CONSTRAINT occurrences_chosen_by_check CHECK (sense_chosen_by IN ('ia', 'usuario'))"
    )
  }

  async down() {
    this.schema.raw('ALTER TABLE occurrences DROP CONSTRAINT IF EXISTS occurrences_chosen_by_check')
    this.schema.raw('ALTER TABLE occurrences DROP CONSTRAINT IF EXISTS occurrences_status_check')
    this.schema.alterTable(this.tableName, (table) => {
      table.dropIndex(['text_id', 'status'])
      table.dropIndex(['user_id', 'status'])
      table.dropUnique(['text_id', 'char_start', 'char_end'])
      table.unique(['text_id', 'card_id', 'char_start', 'char_end'])
      table.dropColumn('analysis_attempts')
      table.dropColumn('suggested_end')
      table.dropColumn('suggested_start')
      table.dropColumn('register')
      table.dropColumn('explanation_en')
      table.dropColumn('explanation_pt')
      table.dropColumn('dictionary_form')
      table.dropColumn('reading')
      table.dropColumn('sense_chosen_by')
      table.dropColumn('status')
      table.dropForeign(['sense_id'])
      table.dropColumn('sense_id')
    })
  }
}
