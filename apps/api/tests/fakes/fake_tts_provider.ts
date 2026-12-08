import type { LanguageCode, VoiceOption } from '@prosa/shared'
import {
  TtsError,
  type SynthesisRequest,
  type TtsErrorCode,
  type TtsProvider,
} from '#services/audio/tts_provider'

export interface FakeTtsOptions {
  appKey?: string | null
  /** Vozes padrão por idioma, na ordem. */
  voices?: Partial<Record<LanguageCode, string[]>>
  /** As vozes da conta, por chave (padrão: duas vozes, iguais para toda chave). */
  account?: (apiKey: string) => VoiceOption[]
  usdPer1kChars?: number
  /** Decide se o pedido falha, e com qual código. */
  fail?: (request: SynthesisRequest) => TtsErrorCode | null
  /** Chaves que checkKey recusa. */
  invalidKeys?: string[]
}

/** O tempo falso de cada caractere: o caractere i vai de i × 50 ms a (i + 1) × 50 ms. */
export function fakeAlignment(text: string) {
  return {
    start: [...text.split('').keys()].map((index) => index * 50),
    end: [...text.split('').keys()].map((index) => (index + 1) * 50),
  }
}

/**
 * Provedor de voz simulado: guarda cada pedido e devolve um "mp3" com o
 * texto dentro. Nenhum teste chama provedor de verdade.
 */
export default class FakeTtsProvider implements TtsProvider {
  readonly model = 'modelo-falso'
  readonly usdPer1kChars: number
  readonly appKey: string | null
  readonly calls: SynthesisRequest[] = []
  /** As chaves com que listVoices foi chamado. */
  readonly listed: string[] = []
  fail: FakeTtsOptions['fail']

  constructor(
    readonly name: string,
    private options: FakeTtsOptions = {}
  ) {
    this.appKey = options.appKey === undefined ? 'chave-do-app' : options.appKey
    this.usdPer1kChars = options.usdPer1kChars ?? 0.1
    this.fail = options.fail
  }

  defaultVoices(language: LanguageCode) {
    return this.options.voices?.[language] ?? [`${this.name}-voz-${language}`]
  }

  async listVoices(apiKey: string, language: LanguageCode) {
    this.listed.push(apiKey)
    const code = this.fail?.({ text: '', language, voiceId: '', apiKey })
    if (code) throw new TtsError(code, `${this.name} falhou: ${code}`)
    return (
      this.options.account?.(apiKey) ?? [
        { id: 'nativa-1', name: 'Mei', gender: 'female', accent: 'standard', fit: 'nativa' },
        { id: 'outra-1', name: 'Sarah', gender: 'female', accent: 'american', fit: 'outra' },
      ]
    )
  }

  async synthesize(request: SynthesisRequest) {
    this.calls.push(request)
    const code = this.fail?.(request)
    if (code) throw new TtsError(code, `${this.name} falhou: ${code}`)
    return {
      audio: new TextEncoder().encode(`${this.name}:${request.voiceId}:${request.text}`),
      contentType: 'audio/mpeg',
      extension: 'mp3',
      ...(request.timed ? { alignment: fakeAlignment(request.text) } : {}),
    }
  }

  async checkKey(apiKey: string) {
    if (this.options.invalidKeys?.includes(apiKey)) {
      throw new TtsError('chave_invalida', 'chave recusada')
    }
  }
}
