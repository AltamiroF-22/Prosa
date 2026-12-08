import { createHash } from 'node:crypto'
import vine, { errors } from '@vinejs/vine'
import type { LanguageCode } from '@prosa/shared'
import { LANGUAGE_NAMES } from '#services/ai/exercise_generation'

/**
 * A parte pura da tradução de uma frase do leitor: o pedido, o esquema da
 * resposta, a conferência e a chave do cache. A IA só traduz; quem escolhe
 * a frase é o servidor (sentenceAround, pelo trecho do menu).
 */

/** A frase mais longa que se traduz de uma vez, em caracteres. */
export const MAX_SENTENCE_CHARS = 1000
/** Quanto do parágrafo vai junto, como contexto, em caracteres. */
export const MAX_CONTEXT_CHARS = 1500

/** A chave do cache: o sha256 da frase, em NFC e sem espaços nas pontas. */
export function sentenceHash(sentence: string) {
  return createHash('sha256').update(sentence.normalize('NFC').trim()).digest('hex')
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

export function systemPrompt(language: LanguageCode) {
  const name = LANGUAGE_NAMES[language]
  return `You translate sentences from ${name} into natural Brazilian Portuguese for a Brazilian learner who is reading a text in ${name}.

Translate only "sentence", the whole of it and nothing else. "context" is the paragraph around it: use it only to understand who or what the sentence talks about, and never translate it. Keep the meaning, the tone and the register (formal, informal, slang). Do not explain, comment or add notes; return only the translation in translation_pt.`
}

export function userPrompt(language: LanguageCode, sentence: string, context: string | null) {
  return JSON.stringify({ language, translate: { sentence, context } })
}

/** JSON Schema da resposta (saída estruturada). */
export const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['translation_pt'],
  properties: {
    translation_pt: { type: 'string' },
  },
} as const

const responseValidator = vine.create({
  translation_pt: vine
    .string()
    .trim()
    .minLength(1)
    .maxLength(MAX_SENTENCE_CHARS * 3),
})

/** A tradução, ou null se a resposta não serve (vazia, longa demais, fora do esquema). */
export async function parseTranslation(json: unknown): Promise<string | null> {
  try {
    const { translation_pt: translation } = await responseValidator.validate(json)
    return translation
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return null
    throw error
  }
}
