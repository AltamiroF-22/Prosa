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

/** Um card como a IA recebe no pedido de exercícios. */
export interface FakeExerciseItem {
  item_id: string
  kind: 'traducao_origem' | 'traducao' | 'transformacao' | 'reescrita'
  term: string
  sense_en: string | null
  sense_pt: string | null
  source_sentence: string | null
}

/**
 * Um pedido de tradução do menu do leitor, como a IA recebe. Na frase,
 * `context` é o parágrafo; na palavra, `term` vem preenchido e a frase traz
 * o termo entre ⟦ ⟧.
 */
export interface FakeTranslationItem {
  sentence: string
  context?: string | null
  term?: string
}

/** O que o teste quer responder para um exercício. */
export type FakeExerciseAnswer = Partial<{
  sentence: string
  translation_pt: string
  transformations: string[]
  transformed: string | null
}>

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
 * mandar. Nenhum teste chama a Anthropic nem a OpenAI de verdade.
 *
 * - `answer(mark, attempt)`: a resposta de cada marca (attempt conta as
 *   chamadas, a partir de 1);
 * - `fail`: faz a chamada falhar com um código (ou decide pela chave);
 * - `appKey`: a chave do app (null: só a do usuário serve).
 */
export default class FakeAiProvider implements AiProvider {
  name = 'fake'
  label = 'IA falsa'
  readonly model = 'modelo-falso'
  appKey: string | null = 'chave-do-app'
  readonly calls: { marks: FakeMark[]; system: string; apiKey: string }[] = []
  /** Os pedidos de exercícios da revisão. */
  readonly exerciseCalls: { items: FakeExerciseItem[]; apiKey: string }[] = []
  /** A resposta de cada exercício (attempt conta os pedidos de exercícios, a partir de 1). */
  exercise: (item: FakeExerciseItem, attempt: number) => FakeExerciseAnswer = simpleExercise
  /** Os pedidos de tradução do leitor (palavra e frase). */
  readonly translationCalls: { item: FakeTranslationItem; system: string; apiKey: string }[] = []
  /** A resposta de cada tradução (attempt conta os pedidos de tradução, a partir de 1). */
  translation: (item: FakeTranslationItem, attempt: number) => unknown = (item) => ({
    translation_pt: item.term ? `pt(${item.term})` : `tradução de: ${item.sentence}`,
  })
  usage: AiUsage = { inputTokens: 1000, outputTokens: 200 }
  fail: AiErrorCode | null | ((apiKey: string) => AiErrorCode | null) = null
  /** Chaves que checkKey recusa. */
  invalidKeys: string[] = []

  constructor(public answer: (mark: FakeMark, attempt: number) => FakeAnswer = firstCandidate) {}

  /** O mesmo provedor com outro nome (para ter dois provedores no teste). */
  named(name: string, label = name) {
    this.name = name
    this.label = label
    return this
  }

  async checkKey(apiKey: string) {
    if (this.invalidKeys.includes(apiKey)) throw new AiError('chave_invalida', 'chave recusada')
  }

  costUsd({ inputTokens, outputTokens }: AiUsage) {
    // US$ 2 e US$ 10 por milhão: 1000 + 200 tokens = US$ 0,004
    return (inputTokens * 2 + outputTokens * 10) / 1_000_000
  }

  async json(request: JsonRequest) {
    const body = JSON.parse(request.prompt) as {
      marks?: FakeMark[]
      items?: FakeExerciseItem[]
      translate?: FakeTranslationItem
      translate_term?: FakeTranslationItem
    }
    if (body.items) return this.exercises(body.items, request.apiKey)
    if (body.translate) return this.translate(body.translate, request)
    if (body.translate_term) return this.translate(body.translate_term, request)
    const marks = body.marks ?? []
    this.calls.push({ marks, system: request.system, apiKey: request.apiKey })
    const code = typeof this.fail === 'function' ? this.fail(request.apiKey) : this.fail
    if (code) throw new AiError(code, `falha simulada: ${code}`, this.usage)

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

  private translate(item: FakeTranslationItem, request: JsonRequest) {
    this.translationCalls.push({ item, system: request.system, apiKey: request.apiKey })
    const code = typeof this.fail === 'function' ? this.fail(request.apiKey) : this.fail
    if (code) throw new AiError(code, `falha simulada: ${code}`, this.usage)
    return {
      json: this.translation(item, this.translationCalls.length),
      usage: this.usage,
      model: this.model,
    }
  }

  private exercises(items: FakeExerciseItem[], apiKey: string) {
    this.exerciseCalls.push({ items, apiKey })
    const code = typeof this.fail === 'function' ? this.fail(apiKey) : this.fail
    if (code) throw new AiError(code, `falha simulada: ${code}`, this.usage)

    const attempt = this.exerciseCalls.length
    return {
      json: {
        items: items.map((item) => ({
          item_id: item.item_id,
          sentence: '',
          translation_pt: '',
          transformations: [],
          transformed: null,
          ...this.exercise(item, attempt),
        })),
      },
      usage: this.usage,
      model: this.model,
    }
  }
}

/**
 * Uma frase nova com o termo e a tradução. Na tradução da origem, a frase de
 * origem; na transformação, o negativo; na reescrita, negativo e passado.
 */
export function simpleExercise(item: FakeExerciseItem): FakeExerciseAnswer {
  if (item.kind === 'traducao_origem') {
    return {
      sentence: item.source_sentence ?? '',
      translation_pt: `tradução de: ${item.source_sentence}`,
    }
  }
  const base = {
    sentence: `We are ${item.term} today.`,
    translation_pt: `Nós estamos ${item.term} hoje.`,
  }
  if (item.kind === 'transformacao') {
    return { ...base, transformations: ['negativo'], transformed: `We are not ${item.term} today.` }
  }
  if (item.kind === 'reescrita') {
    return {
      ...base,
      transformations: ['negativo', 'passado'],
      transformed: `We were not ${item.term} yesterday.`,
    }
  }
  return base
}

/** Escolhe o primeiro sentido candidato (ou cria um, se não há). */
export function firstCandidate(mark: FakeMark): FakeAnswer {
  const first = mark.candidate_senses[0]
  return first
    ? { sense_id: first.sense_id, reading: first.reading ?? mark.dictionary_readings[0] ?? null }
    : { new_sense: { gloss_en: `sense of ${mark.marked_text}`, gloss_pt: 'sentido novo' } }
}
