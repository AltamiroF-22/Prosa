import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import AudioService from '#services/audio/audio_service'
import AudioKeyService from '#services/audio/audio_key_service'
import { audioKeyValidator, audioValidator } from '#validators/audio'

@inject()
export default class AudioController {
  constructor(
    private audio: AudioService,
    private keys: AudioKeyService
  ) {}

  /**
   * GET /audio: o link do áudio do texto (já salvo ou gerado agora), ou
   * 429/503 com o motivo (AudioUnavailable).
   */
  async show({ auth, request }: HttpContext) {
    const { text, language, voice } = await request.validateUsing(audioValidator)
    const clip = await this.audio.clip(auth.getUserOrFail(), {
      text,
      language,
      voice: voice ?? 'f',
    })
    return { data: clip }
  }

  /** GET /audio/settings: a chave do usuário (só os 4 últimos) e o gasto do dia. */
  async settings({ auth }: HttpContext) {
    return { data: await this.audio.settings(auth.getUserOrFail()) }
  }

  /** PUT /audio/keys/:provider: confere a chave no provedor e guarda, cifrada. */
  async saveKey({ auth, params, request }: HttpContext) {
    const { apiKey } = await request.validateUsing(audioKeyValidator)
    const user = auth.getUserOrFail()
    await this.keys.save(user, params.provider, apiKey)
    return { data: await this.audio.settings(user) }
  }

  /** DELETE /audio/keys/:provider */
  async deleteKey({ auth, params }: HttpContext) {
    const user = auth.getUserOrFail()
    await this.keys.remove(user, params.provider)
    return { data: await this.audio.settings(user) }
  }
}
