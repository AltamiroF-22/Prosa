import type { AudioErrorCode, LanguageCode } from '@prosa/shared'

/**
 * Um provedor de transcrição (fala → texto). Cada provedor tem uma
 * implementação; o TranscriptionService decide a ordem, as chaves e os
 * limites. Nenhum provedor sabe de usuário, banco ou relógio.
 */
export interface SttProvider {
  /** Nome curto, igual ao da chave BYOK (`user_api_keys.provider`). */
  readonly name: string
  readonly model: string
  /** Custo estimado por minuto de áudio, em dólar (só para o registro). */
  readonly usdPerMinute: number
  /** Chave do app, de reserva (null: só quem trouxe a própria chave usa). */
  readonly appKey: string | null

  transcribe(request: TranscriptionRequest): Promise<Transcript>
}

export interface TranscriptionRequest {
  /** A gravação, como veio do navegador (webm/opus, ogg, mp4…). Não é guardada. */
  audio: Uint8Array<ArrayBuffer>
  contentType: string
  filename: string
  language: LanguageCode
  apiKey: string
}

export interface Transcript {
  text: string
}

/** Por que um provedor de transcrição falhou. Os mesmos códigos do áudio gerado. */
export type SttErrorCode = Exclude<AudioErrorCode, 'limite_usuario' | 'teto_mensal'>

export class SttError extends Error {
  constructor(
    readonly code: SttErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'SttError'
  }
}
