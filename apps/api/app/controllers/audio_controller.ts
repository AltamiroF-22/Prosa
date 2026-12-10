import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import AudioService from '#services/audio/audio_service'
import AudioKeyService from '#services/audio/audio_key_service'
import TextAudioService from '#services/audio/text_audio_service'
import VoiceChoiceService from '#services/audio/voice_choice_service'
import {
  audioKeyValidator,
  audioValidator,
  audioVoiceParamsValidator,
  audioVoicesValidator,
  audioVoiceValidator,
  timedAudioValidator,
} from '#validators/audio'

@inject()
export default class AudioController {
  constructor(
    private audio: AudioService,
    private keys: AudioKeyService,
    private choices: VoiceChoiceService,
    private textAudio: TextAudioService
  ) {}

  /**
   * GET /audio: o link do áudio do texto (já salvo ou gerado agora), ou
   * 429/503 com o motivo (AudioUnavailable). Com provider e voiceId, só
   * aquela voz (para ouvir antes de escolher).
   */
  async show({ auth, request }: HttpContext) {
    const { text, language, provider, voiceId } = await request.validateUsing(audioValidator)
    const clip = await this.audio.clip(auth.getUserOrFail(), {
      text,
      language,
      voice: provider && voiceId ? { provider, voiceId } : undefined,
    })
    return { data: clip }
  }

  /**
   * GET /audio/timed: o áudio de uma frase solta (a revisão) e o tempo de
   * cada palavra, para pintar a palavra falada. Erros como GET /audio.
   */
  async timed({ auth, request }: HttpContext) {
    const { text, language } = await request.validateUsing(timedAudioValidator)
    return { data: await this.textAudio.timed(auth.getUserOrFail(), text, language) }
  }

  /** GET /texts/:id/audio/pieces: os pedaços do texto para o "Ouvir tudo", sem gerar nada. */
  async textPieces({ auth, params }: HttpContext) {
    return { data: await this.textAudio.pieces(auth.getUserOrFail(), Number(params.id)) }
  }

  /**
   * GET /texts/:id/audio/pieces/:n: o áudio do pedaço e o tempo de cada
   * palavra, ou 429/503 com o motivo (AudioUnavailable), como GET /audio.
   */
  async textPiece({ auth, params }: HttpContext) {
    return {
      data: await this.textAudio.piece(auth.getUserOrFail(), Number(params.id), Number(params.n)),
    }
  }

  /** GET /texts/:id/audio/sentences: as frases do texto para o shadowing, sem gerar nada. */
  async textSentences({ auth, params }: HttpContext) {
    return {
      data: await this.textAudio.pieces(auth.getUserOrFail(), Number(params.id), 'sentences'),
    }
  }

  /**
   * GET /texts/:id/audio/sentences/:n: o áudio da frase, gerada inteira e
   * sozinha, e o tempo de cada palavra. Erros como GET /audio.
   */
  async textSentence({ auth, params }: HttpContext) {
    const user = auth.getUserOrFail()
    return {
      data: await this.textAudio.piece(user, Number(params.id), Number(params.n), 'sentences'),
    }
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

  /** GET /audio/voices?language=: as vozes da conta da chave em uso e a escolhida. */
  async voices({ auth, request }: HttpContext) {
    const { language } = await request.validateUsing(audioVoicesValidator)
    return { data: await this.choices.view(auth.getUserOrFail(), language) }
  }

  /** PUT /audio/voices/:language: escolhe a voz do idioma. */
  async saveVoice({ auth, request }: HttpContext) {
    const { voiceId, params } = await request.validateUsing(audioVoiceValidator)
    return { data: await this.choices.save(auth.getUserOrFail(), params.language, voiceId) }
  }

  /** DELETE /audio/voices/:language: volta para a voz padrão do app. */
  async deleteVoice({ auth, request }: HttpContext) {
    const { params } = await request.validateUsing(audioVoiceParamsValidator)
    return { data: await this.choices.remove(auth.getUserOrFail(), params.language) }
  }
}
