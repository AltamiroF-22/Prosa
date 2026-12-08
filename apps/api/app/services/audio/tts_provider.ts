import type { AudioErrorCode, LanguageCode, VoiceOption } from '@prosa/shared'

/**
 * Um provedor de voz (texto → áudio). Cada provedor tem uma
 * implementação; o AudioService decide a ordem, o cache e os limites.
 * Nenhum provedor sabe de usuário, banco ou relógio.
 */
export interface TtsProvider {
  /** Nome curto, que entra na chave do cache e no registro de gasto. */
  readonly name: string
  readonly model: string
  /** Custo estimado por 1.000 caracteres, em dólar (só para o registro). */
  readonly usdPer1kChars: number
  /** Chave do app, de reserva (null: só quem trouxe a própria chave usa). */
  readonly appKey: string | null

  /**
   * Vozes padrão do app para o idioma, na ordem, para quem não escolheu
   * a sua. Vazio: sem padrão.
   */
  defaultVoices(language: LanguageCode): readonly string[]

  /**
   * As vozes que a chave pode usar, para o usuário escolher, das que
   * combinam mais com o idioma para as que combinam menos.
   */
  listVoices(apiKey: string, language: LanguageCode): Promise<VoiceOption[]>

  synthesize(request: SynthesisRequest): Promise<SynthesizedAudio>

  /** Confere uma chave antes de guardar. Lança TtsError('chave_invalida') se o provedor a recusa. */
  checkKey(apiKey: string): Promise<void>
}

export interface SynthesisRequest {
  text: string
  language: LanguageCode
  voiceId: string
  apiKey: string
  /** Pede também o tempo de cada caractere (o leitor). */
  timed?: boolean
  /** O texto em volta, para a voz manter o tom entre um pedaço e outro. Não é falado. */
  context?: SpeechContext
}

export interface SpeechContext {
  previous?: string
  next?: string
}

/**
 * O tempo de cada caractere do texto pedido, em ms: `start[i]` e `end[i]`
 * são do caractere `text[i]` (índices de UTF-16, como String.slice).
 */
export interface CharAlignment {
  start: number[]
  end: number[]
}

export interface SynthesizedAudio {
  audio: Uint8Array
  contentType: string
  extension: string
  /** Com `timed`: o tempo de cada caractere. Null quando o provedor não deu. */
  alignment?: CharAlignment | null
}

/**
 * Por que um provedor falhou. Além dos códigos que chegam ao front,
 * `voz_indisponivel` diz que aquela voz não serve com aquela chave
 * (não existe, ou é da biblioteca e a conta é gratuita): o serviço tenta
 * a próxima voz candidata com a mesma chave.
 */
export type TtsErrorCode = AudioErrorCode | 'voz_indisponivel'

export class TtsError extends Error {
  constructor(
    readonly code: TtsErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'TtsError'
  }
}
