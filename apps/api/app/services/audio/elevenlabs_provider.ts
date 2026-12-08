import { VOICE_FITS, type LanguageCode, type VoiceFit, type VoiceOption } from '@prosa/shared'
import type { VoiceTable } from '#config/audio'
import {
  TtsError,
  type CharAlignment,
  type SynthesisRequest,
  type SynthesizedAudio,
  type TtsErrorCode,
  type TtsProvider,
} from '#services/audio/tts_provider'

const API = 'https://api.elevenlabs.io'
const TIMEOUT_MS = 30_000
/** Páginas de 100 vozes; uma conta comum tem algumas dezenas. */
const MAX_VOICE_PAGES = 5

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

  defaultVoices(language: LanguageCode) {
    return this.options.voices[language] ?? []
  }

  /** As vozes da conta da chave ("My Voices": as padrão e as que a pessoa adicionou). */
  async listVoices(apiKey: string, language: LanguageCode): Promise<VoiceOption[]> {
    const voices: ElevenLabsVoice[] = []
    let token: string | null = null

    for (let page = 0; page < MAX_VOICE_PAGES; page++) {
      const query = new URLSearchParams({ page_size: '100' })
      if (token) query.set('next_page_token', token)
      const response = await this.call(`/v2/voices?${query}`, {
        headers: { 'xi-api-key': apiKey },
      })
      if (!response.ok) throw await elevenLabsError(response)

      const body = (await response.json()) as ElevenLabsVoicesPage
      voices.push(...(body.voices ?? []))
      token = body.has_more ? (body.next_page_token ?? null) : null
      if (!token) break
    }

    return voiceOptions(voices, language)
  }

  /**
   * Com `timed`, usa o /with-timestamps: o mesmo áudio, pelo mesmo preço,
   * em JSON com o tempo de cada caractere do texto enviado (`alignment`;
   * o `normalized_alignment` é do texto com os números por extenso e não
   * serve para achar a palavra no texto).
   */
  async synthesize({
    text,
    voiceId,
    apiKey,
    timed,
    context,
  }: SynthesisRequest): Promise<SynthesizedAudio> {
    const body: Record<string, string> = { text, model_id: this.model }
    if (context?.previous) body.previous_text = context.previous
    if (context?.next) body.next_text = context.next

    const voice = encodeURIComponent(voiceId)
    const response = await this.call(
      `/v1/text-to-speech/${voice}${timed ? '/with-timestamps' : ''}?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'content-type': 'application/json',
          'accept': timed ? 'application/json' : 'audio/mpeg',
        },
        body: JSON.stringify(body),
      }
    )
    if (!response.ok) throw await elevenLabsError(response)

    if (!timed) {
      return {
        audio: new Uint8Array(await response.arrayBuffer()),
        contentType: 'audio/mpeg',
        extension: 'mp3',
      }
    }

    let timedBody: ElevenLabsTimedAudio
    try {
      timedBody = (await response.json()) as ElevenLabsTimedAudio
    } catch {
      throw new TtsError('provedor_fora', 'A ElevenLabs respondeu sem o áudio.')
    }
    if (!timedBody.audio_base64) {
      throw new TtsError('provedor_fora', 'A ElevenLabs respondeu sem o áudio.')
    }
    return {
      audio: new Uint8Array(Buffer.from(timedBody.audio_base64, 'base64')),
      contentType: 'audio/mpeg',
      extension: 'mp3',
      alignment: charAlignment(text, timedBody.alignment),
    }
  }

  async checkKey(apiKey: string) {
    const response = await this.call('/v1/user/subscription', { headers: { 'xi-api-key': apiKey } })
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

/** Uma voz como a ElevenLabs devolve em GET /v2/voices (só o que usamos). */
export interface ElevenLabsVoice {
  voice_id: string
  name: string
  labels?: { language?: string; accent?: string; gender?: string } | null
  verified_languages?: { language?: string; accent?: string | null }[] | null
}

/** O tempo de cada caractere, como a ElevenLabs devolve (em segundos). */
export interface ElevenLabsAlignment {
  characters: string[]
  character_start_times_seconds: number[]
  character_end_times_seconds: number[]
}

interface ElevenLabsTimedAudio {
  audio_base64?: string
  alignment?: ElevenLabsAlignment | null
}

/**
 * O tempo de cada caractere de `text`, em ms, a partir do `alignment` da
 * ElevenLabs. Um "caractere" dela que ocupa mais de uma unidade de UTF-16
 * (um emoji) repete o tempo em cada unidade. Null se o alinhamento não
 * corresponde ao texto enviado: melhor sem tempo que com o tempo errado.
 */
export function charAlignment(
  text: string,
  alignment: ElevenLabsAlignment | null | undefined
): CharAlignment | null {
  if (!alignment?.characters) return null
  const {
    characters,
    character_start_times_seconds: starts,
    character_end_times_seconds: ends,
  } = alignment
  if (starts?.length !== characters.length || ends?.length !== characters.length) return null

  const start: number[] = []
  const end: number[] = []
  characters.forEach((character, index) => {
    for (let unit = 0; unit < character.length; unit++) {
      start.push(Math.round(starts[index] * 1000))
      end.push(Math.round(ends[index] * 1000))
    }
  })
  return characters.join('') === text ? { start, end } : null
}

interface ElevenLabsVoicesPage {
  voices?: ElevenLabsVoice[]
  has_more?: boolean
  next_page_token?: string | null
}

/**
 * As vozes da conta como opções para o idioma: as nativas (o idioma da
 * voz é este), depois as verificadas nele, depois as outras, que falam
 * pelo modelo multilíngue com sotaque de fora. Dentro de cada grupo, a
 * ordem da ElevenLabs.
 */
export function voiceOptions(voices: ElevenLabsVoice[], language: LanguageCode): VoiceOption[] {
  const options = voices.map((voice): VoiceOption => {
    const labels = voice.labels ?? {}
    const verified = (voice.verified_languages ?? []).find((item) => item.language === language)
    const fit: VoiceFit =
      labels.language === language ? 'nativa' : verified ? 'verificada' : 'outra'
    return {
      id: voice.voice_id,
      name: voice.name,
      gender: labels.gender ?? null,
      accent: (fit === 'verificada' ? verified?.accent : labels.accent) ?? null,
      fit,
    }
  })
  const rank = (option: VoiceOption) => VOICE_FITS.indexOf(option.fit)
  return options
    .map((option, index) => ({ option, index }))
    .sort((a, b) => rank(a.option) - rank(b.option) || a.index - b.index)
    .map(({ option }) => option)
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
