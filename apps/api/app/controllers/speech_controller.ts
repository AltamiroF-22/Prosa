import { readFile, rm } from 'node:fs/promises'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import TranscriptionService from '#services/speech/transcription_service'
import { SPEECH_TYPES, transcriptionValidator } from '#validators/speech'

@inject()
export default class SpeechController {
  constructor(private transcriptions: TranscriptionService) {}

  /** GET /speech/settings: se dá para responder falando (o botão "Falar"). */
  async settings({ auth }: HttpContext) {
    return { data: await this.transcriptions.settings(auth.getUserOrFail()) }
  }

  /**
   * POST /speech/transcriptions: a gravação (multipart `audio`) vira texto.
   * A gravação não é guardada: o arquivo temporário do upload é apagado
   * aqui, dando certo ou não. Sem transcrição, 429/503 (AudioUnavailable).
   */
  async transcribe({ auth, request }: HttpContext) {
    const user = auth.getUserOrFail()
    try {
      const { language, durationMs, audio } = await request.validateUsing(transcriptionValidator)
      const bytes = new Uint8Array(await readFile(audio.tmpPath!))
      // o validator só deixa passar extensão da lista
      const extname = audio.extname!
      const transcript = await this.transcriptions.transcribe(user, {
        audio: bytes,
        contentType: SPEECH_TYPES[extname],
        filename: `fala.${extname}`,
        language,
        durationMs,
      })
      return { data: transcript }
    } finally {
      // apaga o upload mesmo quando a validação recusa (formato, tamanho)
      for (const file of Object.values(request.allFiles()).flat()) {
        if (file.tmpPath) await rm(file.tmpPath, { force: true })
      }
    }
  }
}
