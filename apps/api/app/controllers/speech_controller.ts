import { readFile, rm } from 'node:fs/promises'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import type { HttpRequest } from '@adonisjs/core/http'
import PronunciationService from '#services/speech/pronunciation_service'
import TranscriptionService from '#services/speech/transcription_service'
import { SPEECH_TYPES, pronunciationValidator, transcriptionValidator } from '#validators/speech'

@inject()
export default class SpeechController {
  constructor(
    private transcriptions: TranscriptionService,
    private pronunciations: PronunciationService
  ) {}

  /** GET /speech/settings: se dá para responder falando (o botão "Falar") e se há nota de pronúncia. */
  async settings({ auth }: HttpContext) {
    const user = auth.getUserOrFail()
    return {
      data: {
        ...(await this.transcriptions.settings(user)),
        pronunciation: await this.pronunciations.available(user),
      },
    }
  }

  /**
   * POST /speech/pronunciations: a nota de cada palavra do que a pessoa
   * disse (VUL-40). Só retorno: não grava tentativa nem muda a data. A
   * gravação não é guardada (o upload temporário é apagado aqui). Sem nota,
   * 429/503 (AudioUnavailable).
   */
  async pronounce({ auth, request }: HttpContext) {
    const user = auth.getUserOrFail()
    try {
      const { language, text, durationMs, audio } =
        await request.validateUsing(pronunciationValidator)
      const bytes = new Uint8Array(await readFile(audio.tmpPath!))
      return {
        data: await this.pronunciations.assess(user, { audio: bytes, language, text, durationMs }),
      }
    } finally {
      await removeUploads(request)
    }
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
      await removeUploads(request)
    }
  }
}

/** Apaga os uploads temporários, mesmo quando a validação recusa (formato, tamanho). */
async function removeUploads(request: HttpRequest) {
  for (const file of Object.values(request.allFiles()).flat()) {
    if (file.tmpPath) await rm(file.tmpPath, { force: true })
  }
}
