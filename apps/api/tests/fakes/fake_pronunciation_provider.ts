import type { PronouncedSound } from '@prosa/shared'
import type {
  AssessedWord,
  AssessmentRequest,
  PronunciationProvider,
} from '#services/speech/pronunciation_provider'
import { SttError, type SttErrorCode } from '#services/speech/stt_provider'

/** Um WAV de verdade (PCM 16 bits, mono, `rate` Hz) com `ms` de silêncio. */
export function fakeWav(ms = 500, rate = 16_000) {
  const data = Buffer.alloc(Math.round((rate * ms) / 1000) * 2)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

export interface FakePronunciationOptions {
  appKey?: string | null
  usdPerMinute?: number
  /** A nota e os sons de cada palavra (padrão: 95, sem sons). */
  grade?: (word: string) => { score: number; sounds?: PronouncedSound[] }
  /** Decide se o pedido falha, e com qual código. */
  fail?: (request: AssessmentRequest) => SttErrorCode | null
}

/**
 * Provedor de nota de pronúncia simulado: guarda cada pedido e devolve uma
 * nota para cada palavra do texto (separadas por espaço, sem pontuação),
 * 300 ms cada. Nenhum teste chama o Azure.
 */
export default class FakePronunciationProvider implements PronunciationProvider {
  readonly model = 'nota-falsa'
  readonly usdPerMinute: number
  readonly appKey: string | null
  readonly calls: AssessmentRequest[] = []

  constructor(
    readonly name: string,
    private options: FakePronunciationOptions = {}
  ) {
    this.appKey = options.appKey === undefined ? 'chave-do-app' : options.appKey
    this.usdPerMinute = options.usdPerMinute ?? 0.0167
  }

  async assess(request: AssessmentRequest) {
    this.calls.push(request)
    const code = this.options.fail?.(request)
    if (code) throw new SttError(code, `${this.name} falhou: ${code}`)
    const words: AssessedWord[] = request.text
      .split(/\s+/)
      .map((word) => word.replace(/[^\p{L}']/gu, '').toLowerCase())
      .filter(Boolean)
      .map((word, at) => {
        const graded = this.options.grade?.(word) ?? { score: 95 }
        return {
          word,
          score: graded.score,
          sounds: graded.sounds ?? [],
          offsetMs: at * 300,
          durationMs: 300,
        }
      })
    const score = words.length
      ? Math.round(words.reduce((sum, word) => sum + word.score, 0) / words.length)
      : 0
    return { score, words }
  }
}
