import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Dicionário compartilhado: um lexema é uma entrada estudável (palavra,
 * expressão, bloco ou caractere) de um idioma. Não tem user_id: é o mesmo
 * para todos e só o admin altera (pelos comandos de importação).
 */
export default class extends BaseSchema {
  protected tableName = 'lexemes'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table.string('language', 8).notNullable()
      table.string('term', 128).notNullable()
      // Distingue homógrafos quando for preciso; vazio na maioria das entradas
      table.string('sense', 64).notNullable().defaultTo('')
      table.string('kind', 8).notNullable().defaultTo('word')
      // CEFR (A1…C2) no inglês, HSK 3.0 (HSK1…HSK9) no mandarim
      table.string('level', 8).nullable()
      // Posição na lista de frequência da fonte: menor = mais comum
      table.integer('frequency_rank').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.unique(['language', 'term', 'sense'])
      table.index(['language', 'level'])
      table.index(['language', 'frequency_rank'])
      table.check("?? in ('word', 'phrase', 'chunk', 'char')", ['kind'], 'lexemes_kind_check')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
