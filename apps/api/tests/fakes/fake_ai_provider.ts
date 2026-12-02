import {
  AiError,
  type AiErrorCode,
  type AiProvider,
  type AiUsage,
  type JsonRequest,
} from '#services/ai/ai_provider'

/** Uma marca como a IA recebe (o JSON do pedido). */
export interface FakeMark {
  mark_id: string
  marked_text: string
  sentence: string
  candidate_senses: { sense_id: number; reading: string | null; gloss_en: string | null }[]
  dictionary_readings: string[]
}

/** O que o teste quer responder para uma marca (o resto é preenchido). */
export type FakeAnswer = Partial<{
  marked_text: string
  sense_id: number | null
  new_sense: { gloss_en: string; gloss_pt: string } | null
  dictionary_form: string
  suggested_span: string | null
  reading: string | null
  explanation_pt: string
  explanation_en: string
  register: string
}>

/**
 * Provedor de IA simulado: guarda cada pedido e responde o que o teste
 * mandar. Nenhum teste chama a Anthropic de verdade.
 *
 * - `answer(mark, attempt)`: a resposta de cada marca (attempt conta as
 *   chamadas, a partir de 1);
 * - `fail`: faz a chamada falhar com um código.
 */
export default class FakeAiProvider implements AiProvider {
  readonly name = 'fake'
  readonly model = 'modelo-falso'
  available = true
  readonly calls: { marks: FakeMark[]; system: string }[] = []
  usage: AiUsage = { inputTokens: 1000, outputTokens: 200 }
  fail: AiErrorCode | null = null

  constructor(public answer: (mark: FakeMark, attempt: number) => FakeAnswer = firstCandidate) {}

  costUsd({ inputTokens, outputTokens }: AiUsage) {
    // US$ 2 e US$ 10 por milhão: 1000 + 200 tokens = US$ 0,004
    return (inputTokens * 2 + outputTokens * 10) / 1_000_000
  }

  async json(request: JsonRequest) {
    const { marks } = JSON.parse(request.prompt) as { marks: FakeMark[] }
    this.calls.push({ marks, system: request.system })
    if (this.fail) throw new AiError(this.fail, `falha simulada: ${this.fail}`, this.usage)

    const attempt = this.calls.length
    return {
      json: {
        marks: marks.map((mark) => ({
          mark_id: mark.mark_id,
          marked_text: mark.marked_text,
          sense_id: null,
          new_sense: null,
          dictionary_form: mark.marked_text,
          suggested_span: null,
          reading: mark.dictionary_readings[0] ?? null,
          explanation_pt: `explicação de ${mark.marked_text}`,
          explanation_en: `explanation of ${mark.marked_text}`,
          register: 'neutro',
          ...this.answer(mark, attempt),
        })),
      },
      usage: this.usage,
      model: this.model,
    }
  }
}

/** Escolhe o primeiro sentido candidato (ou cria um, se não há). */
export function firstCandidate(mark: FakeMark): FakeAnswer {
  const first = mark.candidate_senses[0]
  return first
    ? { sense_id: first.sense_id, reading: first.reading ?? mark.dictionary_readings[0] ?? null }
    : { new_sense: { gloss_en: `sense of ${mark.marked_text}`, gloss_pt: 'sentido novo' } }
}
