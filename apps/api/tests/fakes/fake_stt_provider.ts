import {
  SttError,
  type SttErrorCode,
  type SttProvider,
  type TranscriptionRequest,
} from '#services/speech/stt_provider'

/**
 * O começo de um arquivo webm (o cabeçalho EBML com DocType "webm"): o
 * Adonis reconhece a extensão pelos primeiros bytes. Os testes mandam isto
 * seguido do texto "falado", e o provedor falso devolve o texto.
 */
export const WEBM_HEADER = Uint8Array.from([
  0x1a, 0x45, 0xdf, 0xa3, 0x8b, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d,
])

/** Uma "gravação" webm em que se "disse" `said`. */
export function fakeWebm(said: string) {
  return Buffer.concat([WEBM_HEADER, Buffer.from(said)])
}

export interface FakeSttOptions {
  appKey?: string | null
  usdPerMinute?: number
  /** O que o provedor "ouviu" (padrão: o que vem depois do cabeçalho webm, como texto). */
  hear?: (request: TranscriptionRequest) => string
  /** Decide se o pedido falha, e com qual código. */
  fail?: (request: TranscriptionRequest) => SttErrorCode | null
}

/**
 * Provedor de transcrição simulado: guarda cada pedido e devolve como
 * texto o que veio no "áudio". Nenhum teste chama provedor de verdade.
 */
export default class FakeSttProvider implements SttProvider {
  readonly model = 'scribe-falso'
  readonly usdPerMinute: number
  readonly appKey: string | null
  readonly calls: TranscriptionRequest[] = []

  constructor(
    readonly name: string,
    private options: FakeSttOptions = {}
  ) {
    this.appKey = options.appKey === undefined ? 'chave-do-app' : options.appKey
    this.usdPerMinute = options.usdPerMinute ?? 0.006
  }

  async transcribe(request: TranscriptionRequest) {
    this.calls.push(request)
    const code = this.options.fail?.(request)
    if (code) throw new SttError(code, `${this.name} falhou: ${code}`)
    const text =
      this.options.hear?.(request) ??
      new TextDecoder().decode(request.audio.subarray(WEBM_HEADER.length))
    return { text }
  }
}
