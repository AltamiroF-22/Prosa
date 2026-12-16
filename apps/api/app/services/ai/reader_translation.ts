import { createHash } from 'node:crypto'
import vine, { errors } from '@vinejs/vine'
import type { LanguageCode } from '@prosa/shared'
import { LANGUAGE_NAMES } from '#services/ai/card_generation'

/**
 * A parte pura das traduções do menu do leitor: os pedidos, o esquema da
 * resposta, a conferência e a chave do cache. A IA só traduz; quem recorta
 * a palavra e a frase é o servidor (pelo trecho do menu e sentenceAround).
 *
 * - Palavra: a frase vai inteira, com a palavra marcada, para a IA acertar o
 *   sentido ("like" gostar ou "like" como); volta só a palavra traduzida.
 * - Frase: a frase inteira traduzida, com o parágrafo como contexto.
 */

/** A frase mais longa que se manda de uma vez, em caracteres. */
export const MAX_SENTENCE_CHARS = 1000
/** O trecho mais longo que se traduz como "palavra" (o mesmo de marcar). */
export const MAX_TERM_CHARS = 300
/** Quanto do parágrafo vai junto na tradução da frase, em caracteres. */
export const MAX_CONTEXT_CHARS = 1500

/** Marcas em volta da palavra na frase que vai para a IA. */
const OPEN = '⟦'
const CLOSE = '⟧'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const clean = (sentence: string) => sentence.normalize('NFC').trim()

/** A chave do cache da frase: o sha256 da frase, em NFC e sem espaços nas pontas. */
export function sentenceKey(sentence: string) {
  return sha256(clean(sentence))
}

/**
 * A chave do cache da palavra: a frase e a posição do termo nela. A mesma
 * palavra em outra frase é outra chave (pode ser outro sentido).
 */
export function termKey(sentence: string, termStart: number, termEnd: number) {
  return sha256(`${clean(sentence)}\u0000${termStart}:${termEnd}`)
}

/** A frase com a palavra entre ⟦ ⟧ (posições relativas à frase). */
export function markTerm(sentence: string, termStart: number, termEnd: number) {
  return `${sentence.slice(0, termStart)}${OPEN}${sentence.slice(termStart, termEnd)}${CLOSE}${sentence.slice(termEnd)}`
}

/**
 * O parágrafo da frase (até a quebra de linha), para a IA acertar quem é
 * "ele", "isso"… Parágrafo longo é cortado em volta da frase. Null quando
 * o parágrafo é só a frase.
 */
export function paragraphAround(body: string, start: number, end: number): string | null {
  let from = body.lastIndexOf('\n', start - 1) + 1
  let to = body.indexOf('\n', end)
  if (to === -1) to = body.length
  const room = Math.max(0, MAX_CONTEXT_CHARS - (end - start))
  from = Math.max(from, start - Math.ceil(room / 2))
  to = Math.min(to, end + Math.floor(room / 2))
  const paragraph = body.slice(from, to).trim()
  return paragraph === body.slice(start, end).trim() ? null : paragraph
}

export function sentenceSystemPrompt(language: LanguageCode) {
  const name = LANGUAGE_NAMES[language]
  return `You translate sentences from ${name} into natural Brazilian Portuguese for a Brazilian learner who is reading a text in ${name}.

Translate only "sentence", the whole of it and nothing else. "context" is the paragraph around it: use it only to understand who or what the sentence talks about, and never translate it. Keep the meaning, the tone and the register (formal, informal, slang). Do not explain, comment or add notes; return only the translation in translation_pt.`
}

export function sentencePrompt(language: LanguageCode, sentence: string, context: string | null) {
  return JSON.stringify({ language, translate: { sentence, context } })
}

export function termSystemPrompt(language: LanguageCode) {
  const name = LANGUAGE_NAMES[language]
  return `You help a Brazilian learner read a text in ${name} quickly. The learner points at one word or expression in a sentence and wants to know what it means right there.

"sentence" has the term between ${OPEN} and ${CLOSE}. Translate only that term into Brazilian Portuguese, in the sense it has in this sentence (for example, English "like" is "gostar" in "I like tea" but "como" in "it looks like rain"). Read the whole sentence to choose the sense, but never translate the rest of it.

Return in translation_pt the shortest natural Portuguese that fits there: a word or a short expression, with the grammatical form it has in the sentence. No explanations, no alternatives, no quotes.`
}

export function termPrompt(
  language: LanguageCode,
  term: string,
  sentence: string,
  termStart: number,
  termEnd: number
) {
  return JSON.stringify({
    language,
    translate_term: { term, sentence: markTerm(sentence, termStart, termEnd) },
  })
}

/** JSON Schema da resposta (saída estruturada), o mesmo para palavra e frase. */
export const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['translation_pt'],
  properties: {
    translation_pt: { type: 'string' },
  },
} as const

const sentenceValidator = vine.create({
  translation_pt: vine
    .string()
    .trim()
    .minLength(1)
    .maxLength(MAX_SENTENCE_CHARS * 3),
})

const termValidator = vine.create({
  translation_pt: vine.string().trim().minLength(1).maxLength(200),
})

/*
 * ---------- várias frases de uma vez: o modo "com apoio" (VUL-48) ----------
 * A página aberta e a seguinte vão numa chamada só, e cada frase fica no
 * mesmo cache da tradução da frase do menu (sentenceKey).
 */

/** No máximo tantas frases por chamada. */
export const MAX_BATCH_SENTENCES = 30
/** No máximo tantos caracteres (somadas as frases) por chamada. */
export const MAX_BATCH_CHARS = 4000

export function batchSystemPrompt(language: LanguageCode) {
  const name = LANGUAGE_NAMES[language]
  return `You translate sentences from ${name} into natural Brazilian Portuguese for a Brazilian beginner who reads a text in ${name} with the translation under each sentence.

"sentences" are consecutive sentences of the same text, in order: read them together to understand who or what each one talks about, but translate each one on its own, the whole of it and nothing else. Keep the meaning, the tone and the register (formal, informal, slang). Do not merge, split or skip sentences; do not explain, comment or add notes.

Return in translations one item per sentence, with its id and the translation in translation_pt.`
}

export function batchPrompt(language: LanguageCode, sentences: { id: string; sentence: string }[]) {
  return JSON.stringify({ language, translate_sentences: sentences })
}

/** JSON Schema da resposta do lote (saída estruturada). */
export const BATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['translations'],
  properties: {
    translations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'translation_pt'],
        properties: {
          id: { type: 'string' },
          translation_pt: { type: 'string' },
        },
      },
    },
  },
} as const

const batchValidator = vine.create({
  translations: vine.array(
    vine.object({
      id: vine.string(),
      translation_pt: vine.string().trim(),
    })
  ),
})

/**
 * As traduções do lote, por id. Fica de fora o item com id que não foi
 * pedido, repetido, vazio ou longo demais (a frase dele continua sem
 * tradução). Null se a resposta não serve (fora do esquema, ou nenhum
 * item que preste).
 */
export async function parseBatch(
  json: unknown,
  ids: string[]
): Promise<Map<string, string> | null> {
  let translations
  try {
    ;({ translations } = await batchValidator.validate(json))
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return null
    throw error
  }
  const asked = new Set(ids)
  const count = new Map<string, number>()
  for (const { id } of translations) count.set(id, (count.get(id) ?? 0) + 1)

  const result = new Map<string, string>()
  for (const { id, translation_pt: translation } of translations) {
    if (!asked.has(id) || count.get(id) !== 1) continue
    if (translation.length === 0 || translation.length > MAX_SENTENCE_CHARS * 3) continue
    result.set(id, translation)
  }
  return result.size > 0 ? result : null
}

/**
 * A tradução, ou null se a resposta não serve (vazia, longa demais, fora
 * do esquema). A da palavra é curta: uma frase inteira de volta não serve.
 */
export async function parseTranslation(
  json: unknown,
  scope: 'palavra' | 'frase'
): Promise<string | null> {
  try {
    const validator = scope === 'palavra' ? termValidator : sentenceValidator
    const { translation_pt: translation } = await validator.validate(json)
    return translation
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return null
    throw error
  }
}
