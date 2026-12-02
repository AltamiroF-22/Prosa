import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * O card passa a ser da palavra NUM SENTIDO.
 *
 * - `sense_id` nulo = "sentido a definir". Os cards que já existiam ficam
 *   assim, com o mesmo id, degrau, estado do FSRS e tentativas: nenhum
 *   histórico se perde.
 * - Um card por (usuário, sentido), e no máximo um card "a definir" por
 *   (usuário, lexema): a regra antiga, um card por palavra, sai.
 * - `archived_at`: card arquivado sai da fila e mantém o histórico.
 */
export default class extends BaseSchema {
  protected tableName = 'cards'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table
        .integer('sense_id')
        .nullable()
        .unsigned()
        .references('id')
        .inTable('senses')
        .onDelete('SET NULL')
      table.timestamp('archived_at').nullable()
      table.dropUnique(['user_id', 'lexeme_id'])
    })

    this.schema.raw(
      'CREATE UNIQUE INDEX cards_user_sense_unique ON cards (user_id, sense_id) WHERE sense_id IS NOT NULL'
    )
    this.schema.raw(
      'CREATE UNIQUE INDEX cards_user_lexeme_undefined_unique ON cards (user_id, lexeme_id) WHERE sense_id IS NULL'
    )
    this.schema.raw('CREATE INDEX cards_user_lexeme ON cards (user_id, lexeme_id)')
  }

  async down() {
    // Voltar exige de novo um card por palavra: com dois sentidos estudados
    // da mesma palavra, o down falha no unique e nada é apagado.
    this.schema.raw('DROP INDEX IF EXISTS cards_user_lexeme')
    this.schema.raw('DROP INDEX IF EXISTS cards_user_lexeme_undefined_unique')
    this.schema.raw('DROP INDEX IF EXISTS cards_user_sense_unique')
    this.schema.alterTable(this.tableName, (table) => {
      table.unique(['user_id', 'lexeme_id'])
      table.dropColumn('archived_at')
      table.dropForeign(['sense_id'])
      table.dropColumn('sense_id')
    })
  }
}
