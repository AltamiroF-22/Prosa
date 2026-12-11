import { elevenLabsError } from '#services/audio/elevenlabs_provider'
import {
  SttError,
  type SttProvider,
  type Transcript,
  type TranscriptionRequest,
} from '#services/speech/stt_provider'

const API = 'https://api.elevenlabs.io'
const TIMEOUT_MS = 30_000

export interface ElevenLabsSttOptions {
  appKey: string | null
  model: string
  usdPerMinute: number
}

/**
 * ElevenLabs Speech to Text (Scribe). No teste da VUL-26 ele entendeu o
 * sotaque brasileiro forte, respondeu em ~0,4 s por frase e aceitou o
 * webm/opus do navegador sem converter. Ele "corrige" erros de pronúncia
 * quando a frase é previsível (tree → three), mas mantém os de gramática,
 * que são os que a correção olha. Usa a mesma chave da voz.
 */
export default class ElevenLabsSttProvider implements SttProvider {
  readonly name = 'elevenlabs'
  readonly model: string
  readonly usdPerMinute: number
  readonly appKey: string | null

  constructor(
    options: ElevenLabsSttOptions,
    private fetcher: typeof fetch = fetch
  ) {
    this.model = options.model
    this.usdPerMinute = options.usdPerMinute
    this.appKey = options.appKey
  }

  async transcribe({
    audio,
    contentType,
    filename,
    language,
    apiKey,
  }: TranscriptionRequest): Promise<Transcript> {
    const form = new FormData()
    form.append('model_id', this.model)
    form.append('language_code', language)
    // sem "(risos)", "(música)": só o que a pessoa disse
    form.append('tag_audio_events', 'false')
    form.append('file', new Blob([audio], { type: contentType }), filename)

    let response: Response
    try {
      response = await this.fetcher(`${API}/v1/speech-to-text`, {
        method: 'POST',
        headers: { 'xi-api-key': apiKey },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new SttError('provedor_fora', 'A ElevenLabs não respondeu.')
    }

    if (!response.ok) {
      const error = await elevenLabsError(response)
      // "voz indisponível" não existe na transcrição: é o provedor
      const code = error.code === 'voz_indisponivel' ? 'provedor_fora' : error.code
      throw new SttError(code as SttError['code'], error.message)
    }

    let body: { text?: unknown }
    try {
      body = (await response.json()) as { text?: unknown }
    } catch {
      throw new SttError('provedor_fora', 'A ElevenLabs respondeu sem a transcrição.')
    }
    if (typeof body.text !== 'string') {
      throw new SttError('provedor_fora', 'A ElevenLabs respondeu sem a transcrição.')
    }
    return { text: body.text.trim() }
  }
}
