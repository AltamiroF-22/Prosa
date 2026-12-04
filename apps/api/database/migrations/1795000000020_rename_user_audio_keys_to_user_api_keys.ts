import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A tabela de chaves que o usuário traz (BYOK) passa a guardar as de todos
 * os provedores: voz (ElevenLabs) e IA (Anthropic e OpenAI). Uma por
 * provedor, cifrada com a APP_KEY; a tela vê só os 4 últimos caracteres.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.renameTable('user_audio_keys', 'user_api_keys')
  }

  async down() {
    this.schema.renameTable('user_api_keys', 'user_audio_keys')
  }
}
