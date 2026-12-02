import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Os sentidos de um lexema: a unidade de estudo é a palavra NUM SENTIDO.
 * "like" (gostar) e "like" (parecido) são dois sentidos; 行 xíng e 行 háng
 * também (no mandarim o sentido vem com a leitura, `reading`).
 *
 * - Do dicionário: `owner_user_id` nulo, `source` cc-cedict ou oewn, e
 *   `source_ref` identifica a linha no arquivo, para a importação ser
 *   idempotente.
 * - Criado pela IA para um usuário: `owner_user_id` preenchido, só dele
 *   até o admin promover; `source` = ia.
 */
export default class extends BaseSchema {
  protected tableName = 'senses'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table
        .integer('lexeme_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('lexemes')
        .onDelete('CASCADE')
      table.string('language', 8).notNullable()
      // Pinyin do sentido (mandarim); nulo no inglês
      table.string('reading', 64).nullable()
      // Classe gramatical (WordNet: n, v, a, s, r); nula no mandarim
      table.string('part_of_speech', 8).nullable()
      table.text('gloss_en').nullable()
      table.text('gloss_pt').nullable()
      table.string('source', 16).notNullable()
      table.string('source_ref', 128).nullable()
      // Ordem do dicionário: menor = mais comum
      table.integer('position').notNullable().defaultTo(0)
      table
        .integer('owner_user_id')
        .nullable()
        .unsigned()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.index(['lexeme_id'])
      table.index(['owner_user_id'])
      table.check("?? in ('cc-cedict', 'oewn', 'ia')", ['source'], 'senses_source_check')
      table.check('gloss_en is not null or gloss_pt is not null', [], 'senses_has_gloss_check')
    })

    // Idempotência da importação: uma linha por (lexema, fonte, linha do arquivo)
    this.schema.raw(
      'CREATE UNIQUE INDEX senses_dictionary_unique ON senses (lexeme_id, source, source_ref) WHERE owner_user_id IS NULL'
    )
  }

  async down() {
    this.schema.raw('DROP INDEX IF EXISTS senses_dictionary_unique')
    this.schema.dropTable(this.tableName)
  }
}
