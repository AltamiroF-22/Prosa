import vine, { errors } from '@vinejs/vine'
import {
  IDEAL_NEW_PERCENT,
  TEXT_LENGTH_WORDS,
  TEXT_TOPIC_LABELS,
  type LanguageCode,
  type LanguageLevel,
  type TextLength,
  type TextTopic,
} from '@prosa/shared'
import { LANGUAGE_NAMES } from '#services/ai/card_generation'

/**
 * A parte pura do texto escrito pela IA no nível da pessoa (VUL-50): o
 * pedido, o esquema da resposta e as conferências. Quem diz se o texto está
 * no nível é o servidor, com o dicionário (`TextAnalyzer`), nunca a IA.
 *
 * O mesmo motor serve ao "texto do dia com as palavras da fila" (VUL-29):
 * a entrada muda (`focusWords` no lugar do tema), o resto é igual.
 */

/** Até quantos % de palavras novas para a pessoa o texto pode ter (o "no ponto"). */
export const WRITING_MAX_NEW_PERCENT = IDEAL_NEW_PERCENT
/** O vocabulário do nível vai inteiro no pedido só até este tamanho. */
export const MAX_VOCABULARY_IN_PROMPT = 1500
/** Quantas palavras que a pessoa estuda entram no pedido, no máximo. */
export const MAX_STUDIED_IN_PROMPT = 80
/** Quantos títulos anteriores entram no pedido (para não repetir o tema). */
export const MAX_PREVIOUS_TITLES = 20
export const MAX_TITLE_CHARS = 80
export const MAX_WRITTEN_CHARS = 4000

const LEVEL_NAMES: Record<LanguageLevel, string> = {
  iniciante: 'beginner',
  intermediario: 'intermediate',
  avancado: 'advanced',
}

/** Como as frases devem ser em cada nível da pessoa. */
const SENTENCE_STYLE: Record<LanguageLevel, string> = {
  iniciante:
    'very short, simple sentences (one idea each), present tense when possible, and repeat the key words several times',
  intermediario: 'short, clear sentences; simple connectors are fine',
  avancado: 'natural sentences, as in a short article',
}

export interface WritingInput {
  language: LanguageCode
  /** O nível da pessoa (nulo: ainda não respondeu; vale o intermediário). */
  level: LanguageLevel
  /** O nível do dicionário que ela conhece ("HSK 1", "A1"). */
  targetLevel: string
  /** As palavras do dicionário até esse nível, quando cabem no pedido. */
  vocabulary: string[] | null
  /** As palavras que ela já estuda (podem entrar). */
  studied: string[]
  topic: TextTopic
  length: TextLength
  /** Palavras que o texto precisa usar (o texto do dia, VUL-29). */
  focusWords: string[]
  /** Títulos dos textos que a IA já escreveu para ela (não repetir). */
  previousTitles: string[]
  /** Na segunda tentativa: as palavras que saíram do nível. */
  replaceWords: string[]
}

export function writingSystemPrompt(language: LanguageCode) {
  const name = LANGUAGE_NAMES[language]
  return `You write short reading texts in ${name} for a Brazilian learner, at the learner's level. The text is for extensive reading: it must be easy enough that the learner understands almost every word.

Rules:
- Write only in ${name}: no translation, no romanization or pronunciation, no notes;
- Use only words from "allowed_vocabulary" (when given), words at or below "dictionary_level", and words from "studied_words". At most about 1 in 20 words may be new, and only when the topic needs it;
- When "must_use" is not empty, use every word in it, naturally;
- "replace_words" lists words of a previous draft that were above the learner's level: do not use them;
- Avoid personal names, except very common short ones; avoid numbers written as digits;
- Make it a small story or description with a beginning and an end, about "topic". When "topic" is "surprise", choose an everyday topic yourself, different from "previous_titles";
- Split it into short paragraphs separated by a blank line;
- "title": short and simple, in ${name}, using the same easy words.

Return only the JSON.`
}

export function writingPrompt(input: WritingInput) {
  return JSON.stringify({
    write_text: {
      language: input.language,
      learner_level: LEVEL_NAMES[input.level],
      dictionary_level: input.targetLevel,
      sentence_style: SENTENCE_STYLE[input.level],
      topic: input.topic === 'surpresa' ? 'surprise' : TEXT_TOPIC_LABELS[input.topic],
      approximate_words: TEXT_LENGTH_WORDS[input.length],
      allowed_vocabulary: input.vocabulary,
      studied_words: input.studied,
      must_use: input.focusWords,
      previous_titles: input.previousTitles,
      replace_words: input.replaceWords,
    },
  })
}

/** JSON Schema da resposta (saída estruturada). */
export const WRITING_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    text: { type: 'string' },
  },
  required: ['title', 'text'],
  additionalProperties: false,
}

const writingValidator = vine.create({
  title: vine.string().trim().minLength(1).maxLength(MAX_TITLE_CHARS),
  text: vine.string().trim().minLength(1).maxLength(MAX_WRITTEN_CHARS),
})

export interface Written {
  title: string
  text: string
}

/**
 * Lê a resposta da IA: título de uma linha e texto. Null quando não serve
 * (falta campo, título com quebra de linha, longo demais).
 */
export async function parseWriting(json: unknown): Promise<Written | null> {
  try {
    const { title, text } = await writingValidator.validate(json)
    if (/[\r\n]/.test(title)) return null
    // os parágrafos ficam; as linhas em branco repetidas viram uma
    return { title, text: text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n') }
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return null
    throw error
  }
}

/** Por que o texto não serve, ou null quando serve. */
export type WritingProblem = 'tamanho' | 'nivel'

/**
 * A conferência do servidor: o tamanho (de metade ao dobro do pedido) e a
 * parte de palavras novas para a pessoa (até `WRITING_MAX_NEW_PERCENT`).
 */
export function checkWriting(
  length: TextLength,
  difficulty: { wordCount: number; newWords: number }
): WritingProblem | null {
  const target = TEXT_LENGTH_WORDS[length]
  if (difficulty.wordCount < target / 2 || difficulty.wordCount > target * 2) return 'tamanho'
  if (difficulty.newWords * 100 > difficulty.wordCount * WRITING_MAX_NEW_PERCENT) return 'nivel'
  return null
}
