import type {
  AssessedWord,
  Assessment,
  AssessmentRequest,
  PronunciationProvider,
} from '#services/speech/pronunciation_provider'
import { SttError } from '#services/speech/stt_provider'

const TIMEOUT_MS = 30_000
/** O Azure mede o tempo em unidades de 100 ns. */
const TICKS_PER_MS = 10_000

/**
 * Os locales em que o Azure devolve os fonemas em IPA (θ, iː…). Nos outros
 * (zh-CN) ele dá a sílaba com o tom ("ming 2"), que já é o que a dica usa.
 */
const IPA_LOCALES = ['en-US', 'en-GB']

export interface AzurePronunciationOptions {
  appKey: string | null
  region: string | null
  usdPerMinute: number
}

/** O pedaço da resposta do Azure que importa. A nota vem solta ou dentro de `PronunciationAssessment`. */
interface AzureScores {
  AccuracyScore?: number
  PronScore?: number
  PronunciationAssessment?: { AccuracyScore?: number; PronScore?: number }
}
interface AzureWord extends AzureScores {
  Word?: string
  Offset?: number
  Duration?: number
  Phonemes?: (AzureScores & { Phoneme?: string })[]
}
interface AzureResponse {
  RecognitionStatus?: string
  NBest?: (AzureScores & { Words?: AzureWord[] })[]
}

/**
 * Azure AI Speech, Pronunciation Assessment (REST de áudio curto). No teste
 * da VUL-26 ele não reprovou o sotaque brasileiro e pegou no som o erro que
 * a transcrição esconde ("tree" por "three": th 9). A REST não aceita webm:
 * recebe WAV PCM, que o navegador converte.
 *
 * O texto de referência é o que a pessoa disse (a transcrição), não a
 * resposta certa: a nota é de como ela disse, e a gramática fica com a
 * correção. Por isso não há `EnableMiscue` (palavra a mais ou a menos).
 */
export default class AzurePronunciationProvider implements PronunciationProvider {
  readonly name = 'azure'
  readonly model = 'pronunciation-assessment'
  readonly usdPerMinute: number
  readonly appKey: string | null
  private region: string | null

  constructor(
    options: AzurePronunciationOptions,
    private fetcher: typeof fetch = fetch
  ) {
    this.region = options.region
    this.appKey = options.region ? options.appKey : null
    this.usdPerMinute = options.usdPerMinute
  }

  async assess({
    audio,
    sampleRate,
    text,
    locale,
    apiKey,
  }: AssessmentRequest): Promise<Assessment> {
    if (!this.region) throw new SttError('nao_configurado', 'Falta a região do Azure.')
    const config = {
      ReferenceText: text,
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      Dimension: 'Comprehensive',
      ...(IPA_LOCALES.includes(locale) ? { PhonemeAlphabet: 'IPA' } : {}),
    }
    const url =
      `https://${this.region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1` +
      `?language=${encodeURIComponent(locale)}&format=detailed`

    let response: Response
    try {
      response = await this.fetcher(url, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': apiKey,
          'Content-Type': `audio/wav; codecs=audio/pcm; samplerate=${sampleRate}`,
          'Pronunciation-Assessment': Buffer.from(JSON.stringify(config)).toString('base64'),
          'Accept': 'application/json',
        },
        body: audio,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new SttError('provedor_fora', 'O Azure não respondeu.')
    }

    if (!response.ok) throw await azureError(response)

    let body: AzureResponse
    try {
      body = (await response.json()) as AzureResponse
    } catch {
      throw new SttError('provedor_fora', 'O Azure respondeu sem a nota.')
    }
    return assessmentOf(body)
  }
}

/** A resposta do Azure como Assessment. Sem fala reconhecida: nenhuma palavra. */
export function assessmentOf(body: AzureResponse): Assessment {
  if (body.RecognitionStatus !== 'Success') {
    // NoMatch, InitialSilenceTimeout, BabbleTimeout: não houve fala que desse para avaliar
    if (body.RecognitionStatus && body.RecognitionStatus !== 'Error') return { score: 0, words: [] }
    throw new SttError('provedor_fora', 'O Azure não conseguiu avaliar a gravação.')
  }
  const best = body.NBest?.[0]
  if (!best) return { score: 0, words: [] }
  const words: AssessedWord[] = (best.Words ?? [])
    .filter((word) => typeof word.Word === 'string' && word.Word !== '')
    .map((word) => ({
      word: word.Word!,
      score: accuracy(word),
      offsetMs: Math.round((word.Offset ?? 0) / TICKS_PER_MS),
      durationMs: Math.round((word.Duration ?? 0) / TICKS_PER_MS),
      sounds: (word.Phonemes ?? [])
        .filter((phoneme) => phoneme.Phoneme)
        .map((phoneme) => ({ sound: phoneme.Phoneme!, score: accuracy(phoneme) })),
    }))
  const score = best.PronScore ?? best.PronunciationAssessment?.PronScore ?? accuracy(best)
  return { score: Math.round(score), words }
}

function accuracy(scores: AzureScores) {
  return Math.round(scores.AccuracyScore ?? scores.PronunciationAssessment?.AccuracyScore ?? 0)
}

/** O código de cada erro do Azure. Cota do plano gratuito esgotada vem como 403. */
async function azureError(response: Response) {
  const raw = await response.text().catch(() => '')
  const detail = raw.toLowerCase()
  if (response.status === 401) return new SttError('chave_invalida', 'O Azure recusou a chave.')
  if (response.status === 403) {
    return detail.includes('quota')
      ? new SttError('sem_credito', 'A cota do Azure acabou.')
      : new SttError('chave_invalida', 'O Azure recusou a chave.')
  }
  if (response.status === 429) {
    return new SttError('limite_provedor', 'O Azure está recebendo pedidos demais.')
  }
  return new SttError('provedor_fora', `O Azure respondeu ${response.status}.`)
}
