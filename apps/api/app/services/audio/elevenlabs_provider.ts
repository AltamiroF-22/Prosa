import type { AudioVoice, LanguageCode } from '@prosa/shared'
import type { VoiceTable } from '#config/audio'
import {
  TtsError,
  type SynthesisRequest,
  type SynthesizedAudio,
  type TtsErrorCode,
  type TtsProvider,
} from '#services/audio/tts_provider'

const API = 'https://api.elevenlabs.io/v1'
const TIMEOUT_MS = 30_000

export interface ElevenLabsOptions {
  appKey: string | null
  model: string
  usdPer1kChars: number
  voices: VoiceTable
}

/**
 * ElevenLabs. Os erros de crédito e de limite vêm pelo código HTTP, mas
 * a ElevenLabs responde "sem crédito" com 401 (o mesmo da chave errada):
 * o `detail.status` do corpo separa os dois.
 */
export default class ElevenLabsProvider implements TtsProvider {
  readonly name = 'elevenlabs'
  readonly model: string
  readonly usdPer1kChars: number
  readonly appKey: string | null

  constructor(
    private options: ElevenLabsOptions,
    private fetcher: typeof fetch = fetch
  ) {
    this.model = options.model
    this.usdPer1kChars = options.usdPer1kChars
    this.appKey = options.appKey
  }

  voices(language: LanguageCode, voice: AudioVoice) {
    return this.options.voices[language]?.[voice] ?? []
  }

  async synthesize({ text, voiceId, apiKey }: SynthesisRequest): Promise<SynthesizedAudio> {
    const response = await this.call(
      `/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'content-type': 'application/json',
          'accept': 'audio/mpeg',
        },
        body: JSON.stringify({ text, model_id: this.model }),
      }
    )
    if (!response.ok) throw await elevenLabsError(response)

    return {
      audio: new Uint8Array(await response.arrayBuffer()),
      contentType: 'audio/mpeg',
      extension: 'mp3',
    }
  }

  async checkKey(apiKey: string) {
    const response = await this.call('/user/subscription', { headers: { 'xi-api-key': apiKey } })
    if (response.ok) return

    const error = await elevenLabsError(response)
    // Chave com permissões restritas (só texto para voz) não lê a assinatura,
    // mas é válida
    if (error.message.includes('missing_permissions')) return
    throw error
  }

  private async call(path: string, init: RequestInit) {
    try {
      return await this.fetcher(`${API}${path}`, {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new TtsError('provedor_fora', 'A ElevenLabs não respondeu.')
    }
  }
}

/** Traduz a resposta de erro da ElevenLabs para um TtsError. */
export async function elevenLabsError(response: Response): Promise<TtsError> {
  let detail: { status?: string; code?: string; message?: string } = {}
  try {
    const body = (await response.json()) as { detail?: unknown }
    if (body.detail && typeof body.detail === 'object') detail = body.detail as typeof detail
    else if (typeof body.detail === 'string') detail = { message: body.detail }
  } catch {
    // corpo vazio ou não-JSON: decide só pelo código
  }

  const status = (detail.status ?? detail.code ?? '').toLowerCase()
  const code = classifyElevenLabsError(response.status, status, detail.message ?? '')
  return new TtsError(code, `ElevenLabs ${response.status} ${status}`.trim())
}

/** A regra, separada para testar sem rede. */
export function classifyElevenLabsError(
  httpStatus: number,
  status: string,
  message: string
): TtsErrorCode {
  if (httpStatus === 402 || status.includes('quota') || status.includes('credit')) {
    // biblioteca de vozes fora do plano: é a voz, não o crédito
    if (status.includes('voice') || /library|plan/i.test(message)) return 'voz_indisponivel'
    return 'sem_credito'
  }
  if (httpStatus === 429) return 'limite_provedor'
  if (httpStatus === 401 || httpStatus === 403) {
    if (status.includes('voice')) return 'voz_indisponivel'
    return 'chave_invalida'
  }
  if (httpStatus >= 500) return 'provedor_fora'
  if (status.includes('voice') || /voice/i.test(message)) return 'voz_indisponivel'
  return 'provedor_fora'
}
