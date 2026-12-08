import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * O tempo de cada caractere do texto do áudio, em ms, como o provedor deu
 * (`{ start: number[], end: number[] }`). Dele sai o tempo de cada palavra
 * (destaque, "tocar daqui"). Por caractere, e não por palavra: se o corte
 * em palavras mudar, o tempo se recalcula sem gerar o áudio de novo.
 *
 * Nulo: o áudio foi gerado sem o tempo. Quem pede o tempo gera de novo.
 */
export default class extends BaseSchema {
  protected tableName = 'audio_clips'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.jsonb('alignment').nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('alignment')
    })
  }
}
