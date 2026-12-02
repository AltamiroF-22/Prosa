import type { AudioVoice, LanguageCode } from '@prosa/shared'
import {
  TtsError,
  type SynthesisRequest,
  type TtsErrorCode,
  type TtsProvider,
} from '#services/audio/tts_provider'

export interface FakeTtsOptions {
  appKey?: string | null
  /** Vozes por idioma (as mesmas para f e m), na ordem. */
  voices?: Partial<Record<LanguageCode, string[]>>
  usdPer1kChars?: number
  /** Decide se o pedido falha, e com qual código. */
  fail?: (request: SynthesisRequest) => TtsErrorCode | null
  /** Chaves que checkKey recusa. */
  invalidKeys?: string[]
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
  fail: FakeTtsOptions['fail']

  constructor(
    readonly name: string,
    private options: FakeTtsOptions = {}
  ) {
    this.appKey = options.appKey === undefined ? 'chave-do-app' : options.appKey
    this.usdPer1kChars = options.usdPer1kChars ?? 0.1
    this.fail = options.fail
  }

  voices(language: LanguageCode, _voice: AudioVoice) {
    return this.options.voices?.[language] ?? [`${this.name}-voz-${language}`]
  }

  async synthesize(request: SynthesisRequest) {
    this.calls.push(request)
    const code = this.fail?.(request)
    if (code) throw new TtsError(code, `${this.name} falhou: ${code}`)
    return {
      audio: new TextEncoder().encode(`${this.name}:${request.voiceId}:${request.text}`),
      contentType: 'audio/mpeg',
      extension: 'mp3',
    }
  }

  async checkKey(apiKey: string) {
    if (this.options.invalidKeys?.includes(apiKey)) {
      throw new TtsError('chave_invalida', 'chave recusada')
    }
  }
}
