import vine, { errors } from '@vinejs/vine'
import type { LanguageCode } from '@prosa/shared'
import { LANGUAGE_NAMES } from '#services/ai/card_generation'

/**
 * A parte pura do significado em português dos sentidos (VUL-45): o pedido,
 * o esquema da resposta e a conferência. A IA só escreve o significado; quem
 * escolhe os sentidos e grava é o servidor.
 *
 * Um pedido por palavra, com todos os sentidos dela que ainda não têm o
 * português: cada um volta com um significado curto ("gostar", "como,
 * parecido com"), como num dicionário bilíngue.
 */

/** O significado mais longo que se aceita, em caracteres. */
export const MAX_GLOSS_PT_CHARS = 120
/** Quantos sentidos vão num pedido (os primeiros, na ordem do dicionário). */
export const MAX_SENSES_PER_CALL = 40

/** Um sentido como vai para a IA. */
export interface GlossSense {
  id: number
  partOfSpeech: string | null
  reading: string | null
  glossEn: string | null
}

export function glossSystemPrompt(language: LanguageCode) {
  const name = LANGUAGE_NAMES[language]
  return `You write a bilingual ${name}–Brazilian Portuguese dictionary for Brazilian learners, many of them beginners.

You receive one ${name} term and some of its senses, each with an English gloss (and the part of speech or the reading, when known). For each sense, write its meaning in Brazilian Portuguese the way a bilingual dictionary does: one to four words, or a short phrase, never a definition or an explanation. Use commas between close synonyms ("como, parecido com"). Verbs in the infinitive. Each sense keeps its own meaning: do not merge senses, and do not write the same Portuguese for two different senses unless they really mean the same thing. Return one item per sense_id you received, with the same sense_id.`
}

export function glossPrompt(language: LanguageCode, term: string, senses: GlossSense[]) {
  return JSON.stringify({
    language,
    gloss_senses: {
      term,
      senses: senses.map((sense) => ({
        sense_id: sense.id,
        part_of_speech: sense.partOfSpeech,
        reading: sense.reading,
        gloss_en: sense.glossEn,
      })),
    },
  })
}

export const GLOSS_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['senses'],
  properties: {
    senses: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['sense_id', 'gloss_pt'],
        properties: { sense_id: { type: 'integer' }, gloss_pt: { type: 'string' } },
      },
    },
  },
}

const responseValidator = vine.create({
  senses: vine.array(
    vine.object({
      sense_id: vine.number().withoutDecimals(),
      gloss_pt: vine.string().trim(),
    })
  ),
})

/**
 * Confere a resposta: só os sentidos pedidos, um significado por sentido,
 * não vazio, curto e sem quebra de linha. O que não serve fica de fora (o
 * sentido continua sem o português). Null: a resposta inteira não serve.
 */
export async function parseGlosses(
  json: unknown,
  asked: number[]
): Promise<Map<number, string> | null> {
  let parsed
  try {
    parsed = await responseValidator.validate(json)
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return null
    throw error
  }

  const wanted = new Set(asked)
  const glosses = new Map<number, string>()
  for (const { sense_id: id, gloss_pt: gloss } of parsed.senses) {
    if (!wanted.has(id) || glosses.has(id)) continue
    if (gloss.length === 0 || gloss.length > MAX_GLOSS_PT_CHARS || /[\r\n]/.test(gloss)) continue
    glosses.set(id, gloss)
  }
  return glosses.size > 0 ? glosses : null
}
