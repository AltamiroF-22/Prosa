import type { PronouncedSound } from '@prosa/shared'

/**
 * Um provedor de nota de pronúncia: recebe a gravação e o texto que a
 * pessoa disse e devolve a nota de cada palavra e de cada som. O
 * PronunciationService decide a ordem, as chaves e os limites; nenhum
 * provedor sabe de usuário, banco ou relógio. Os erros são SttError, com
 * os mesmos códigos da transcrição.
 */
export interface PronunciationProvider {
  /** Nome curto, igual ao da chave BYOK (`user_api_keys.provider`). */
  readonly name: string
  readonly model: string
  /** Custo estimado por minuto de áudio, em dólar (só para o registro). */
  readonly usdPerMinute: number
  /** Chave do app, de reserva (null: o provedor não está configurado). */
  readonly appKey: string | null

  assess(request: AssessmentRequest): Promise<Assessment>
}

export interface AssessmentRequest {
  /** A gravação em WAV, PCM 16 bits mono (o navegador converte). Não é guardada. */
  audio: Uint8Array<ArrayBuffer>
  sampleRate: number
  /** O texto que a pessoa disse (o que o app entendeu). */
  text: string
  /** Locale BCP 47 do idioma (`adapter.locale`): en-US, zh-CN. */
  locale: string
  apiKey: string
}

export interface AssessedWord {
  word: string
  /** 0 a 100. */
  score: number
  /** Onde a palavra está na gravação, em ms. */
  offsetMs: number
  durationMs: number
  /** Os sons, na ordem: fonemas em IPA (inglês) ou sílabas com o tom (mandarim). */
  sounds: PronouncedSound[]
}

export interface Assessment {
  /** A nota geral, de 0 a 100. */
  score: number
  /** Vazio: o provedor não reconheceu fala na gravação. */
  words: AssessedWord[]
}
