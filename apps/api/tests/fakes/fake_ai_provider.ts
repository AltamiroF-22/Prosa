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

/** Uma nota (frase) como a IA recebe no pedido dos cards da frase. */
export interface FakeNoteItem {
  item_id: string
  term: string
  sense_en: string | null
  sense_pt: string | null
  sentence: string
  changes: string[]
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

/** Uma frase do lote do modo "com apoio" (VUL-48), como a IA recebe. */
export interface FakeBatchSentence {
  id: string
  sentence: string
}

/** Um pedido do significado em português dos sentidos (VUL-45), como a IA recebe. */
export interface FakeGlossItem {
  term: string
  senses: {
    sense_id: number
    part_of_speech: string | null
    reading: string | null
    gloss_en: string | null
  }[]
}

/** Um pedido de correção da revisão, como a IA recebe. */
export interface FakeCorrectionItem {
  kind: string
  instruction: string
  prompt: string
  reference: string | null
  term: string
  sense: string | null
  answer: string
}

/** Um pedido de texto no nível da pessoa (VUL-50), como a IA recebe. */
export interface FakeWriteItem {
  language: string
  learner_level: string
  dictionary_level: string
  sentence_style: string
  topic: string
  approximate_words: number
  allowed_vocabulary: string[] | null
  studied_words: string[]
  must_use: string[]
  previous_titles: string[]
  replace_words: string[]
}

/** Uma mudança como a IA devolve. */
export interface FakeChange {
  change: string
  reference: string
  term_in_reference: string
  detail: string | null
  hint?: string
}

/** O que o teste quer responder para uma nota. */
export type FakeNoteAnswer = Partial<{
  translation_pt: string
  translation_hint: string
  changes: FakeChange[]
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
  /** Os pedidos dos cards da frase. */
  readonly cardCalls: { items: FakeNoteItem[]; apiKey: string }[] = []
  /** A resposta de cada nota (attempt conta os pedidos dos cards, a partir de 1). */
  cards: (item: FakeNoteItem, attempt: number) => FakeNoteAnswer = simpleCards
  /** Os pedidos de tradução do leitor (palavra e frase). */
  readonly translationCalls: { item: FakeTranslationItem; system: string; apiKey: string }[] = []
  /** A resposta de cada tradução (attempt conta os pedidos de tradução, a partir de 1). */
  translation: (item: FakeTranslationItem, attempt: number) => unknown = (item) => ({
    translation_pt: item.term ? `pt(${item.term})` : `tradução de: ${item.sentence}`,
  })
  /** Os pedidos de várias frases de uma vez (o modo "com apoio"). */
  readonly batchCalls: { sentences: FakeBatchSentence[]; system: string; apiKey: string }[] = []
  /** A resposta de cada lote (attempt conta os lotes, a partir de 1). */
  batch: (sentences: FakeBatchSentence[], attempt: number) => unknown = (sentences) => ({
    translations: sentences.map(({ id, sentence }) => ({
      id,
      translation_pt: `tradução de: ${sentence}`,
    })),
  })
  /** Os pedidos do significado em português dos sentidos. */
  readonly glossCalls: { item: FakeGlossItem; system: string; apiKey: string }[] = []
  /** A resposta de cada pedido de significado (attempt conta os pedidos, a partir de 1). */
  gloss: (item: FakeGlossItem, attempt: number) => unknown = (item) => ({
    senses: item.senses.map((sense) => ({
      sense_id: sense.sense_id,
      gloss_pt: `pt(${sense.gloss_en})`,
    })),
  })
  /** Os pedidos de correção da revisão. */
  readonly correctionCalls: { item: FakeCorrectionItem; system: string; apiKey: string }[] = []
  /** A resposta de cada correção (attempt conta os pedidos, a partir de 1). */
  correction: (item: FakeCorrectionItem, attempt: number) => unknown = (item) => ({
    correct: false,
    corrected: `corrigido: ${item.answer}`,
    mistakes: [{ wrong: '', right: 'corrigido: ', why_pt: 'explicação da correção' }],
    tip_pt: '',
    suggested_answer: 'nao_lembrei',
  })
  /** Os pedidos de texto no nível da pessoa. */
  readonly writeCalls: { item: FakeWriteItem; system: string; apiKey: string }[] = []
  /** A resposta de cada pedido de texto (attempt conta os pedidos, a partir de 1). */
  write: (item: FakeWriteItem, attempt: number) => unknown = () => ({
    title: 'A text',
    text: 'A text.',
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
      items?: FakeNoteItem[]
      translate?: FakeTranslationItem
      translate_term?: FakeTranslationItem
      translate_sentences?: FakeBatchSentence[]
      correct_answer?: FakeCorrectionItem
      gloss_senses?: FakeGlossItem
      write_text?: FakeWriteItem
    }
    if (body.items) return this.noteCards(body.items, request.apiKey)
    if (body.translate) return this.translate(body.translate, request)
    if (body.translate_term) return this.translate(body.translate_term, request)
    if (body.translate_sentences) return this.translateBatch(body.translate_sentences, request)
    if (body.correct_answer) return this.correct(body.correct_answer, request)
    if (body.gloss_senses) return this.glossSenses(body.gloss_senses, request)
    if (body.write_text) return this.writeText(body.write_text, request)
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

  private translateBatch(sentences: FakeBatchSentence[], request: JsonRequest) {
    this.batchCalls.push({ sentences, system: request.system, apiKey: request.apiKey })
    const code = typeof this.fail === 'function' ? this.fail(request.apiKey) : this.fail
    if (code) throw new AiError(code, `falha simulada: ${code}`, this.usage)
    return {
      json: this.batch(sentences, this.batchCalls.length),
      usage: this.usage,
      model: this.model,
    }
  }

  private glossSenses(item: FakeGlossItem, request: JsonRequest) {
    this.glossCalls.push({ item, system: request.system, apiKey: request.apiKey })
    const code = typeof this.fail === 'function' ? this.fail(request.apiKey) : this.fail
    if (code) throw new AiError(code, `falha simulada: ${code}`, this.usage)
    return { json: this.gloss(item, this.glossCalls.length), usage: this.usage, model: this.model }
  }

  private writeText(item: FakeWriteItem, request: JsonRequest) {
    this.writeCalls.push({ item, system: request.system, apiKey: request.apiKey })
    const code = typeof this.fail === 'function' ? this.fail(request.apiKey) : this.fail
    if (code) throw new AiError(code, `falha simulada: ${code}`, this.usage)
    return { json: this.write(item, this.writeCalls.length), usage: this.usage, model: this.model }
  }

  private correct(item: FakeCorrectionItem, request: JsonRequest) {
    this.correctionCalls.push({ item, system: request.system, apiKey: request.apiKey })
    const code = typeof this.fail === 'function' ? this.fail(request.apiKey) : this.fail
    if (code) throw new AiError(code, `falha simulada: ${code}`, this.usage)
    return {
      json: this.correction(item, this.correctionCalls.length),
      usage: this.usage,
      model: this.model,
    }
  }

  private noteCards(items: FakeNoteItem[], apiKey: string) {
    this.cardCalls.push({ items, apiKey })
    const code = typeof this.fail === 'function' ? this.fail(apiKey) : this.fail
    if (code) throw new AiError(code, `falha simulada: ${code}`, this.usage)

    const attempt = this.cardCalls.length
    return {
      json: {
        items: items.map((item) => ({
          item_id: item.item_id,
          translation_pt: '',
          changes: [],
          ...this.cards(item, attempt),
        })),
      },
      usage: this.usage,
      model: this.model,
    }
  }
}

/**
 * A tradução da frase e, das mudanças pedidas, a negativa e a pergunta
 * (com a palavra como veio), com uma pista de gramática na tradução e na
 * negativa.
 */
export function simpleCards(item: FakeNoteItem): FakeNoteAnswer {
  const plain = item.sentence.replace(/[.!?]+$/, '')
  const changes: FakeChange[] = []
  if (item.changes.includes('negativa')) {
    changes.push({
      change: 'negativa',
      reference: `It is not true that ${plain}.`,
      term_in_reference: item.term,
      detail: null,
      hint: 'a negativa aqui usa not',
    })
  }
  if (item.changes.includes('pergunta')) {
    changes.push({
      change: 'pergunta',
      reference: `Is it true that ${plain}?`,
      term_in_reference: item.term,
      detail: null,
    })
  }
  return {
    translation_pt: `tradução de: ${item.sentence}`,
    translation_hint: 'a frase começa pelo adjetivo',
    changes,
  }
}

/** Escolhe o primeiro sentido candidato (ou cria um, se não há). */
export function firstCandidate(mark: FakeMark): FakeAnswer {
  const first = mark.candidate_senses[0]
  return first
    ? { sense_id: first.sense_id, reading: first.reading ?? mark.dictionary_readings[0] ?? null }
    : { new_sense: { gloss_en: `sense of ${mark.marked_text}`, gloss_pt: 'sentido novo' } }
}
