import vine, { errors } from '@vinejs/vine'
import type { Infer } from '@vinejs/vine/types'
import type { LanguageCode } from '@prosa/shared'

/**
 * A parte pura da análise de sentidos: o pedido, o esquema da resposta, a
 * validação (VineJS) e as conferências do servidor. Não lê banco nem
 * chama a IA (isso é do SenseAnalysisService).
 */

export const REGISTERS = ['neutro', 'formal', 'informal', 'gíria', 'literário', 'técnico'] as const

export interface Candidate {
  id: number
  reading: string | null
  partOfSpeech: string | null
  glossEn: string | null
  glossPt: string | null
}

/** Uma marca do lote, como vai para a IA e como o servidor confere a volta. */
export interface MarkInput {
  markId: string
  start: number
  end: number
  markedText: string
  sentence: string
  paragraph: string
  candidates: Candidate[]
  /** As leituras do dicionário (pinyin ou IPA) da palavra marcada. */
  readings: string[]
}

const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  zh: 'Mandarin Chinese (simplified characters)',
}

export function systemPrompt(language: LanguageCode) {
  return `You help a Brazilian learner of ${LANGUAGE_NAMES[language]}. While reading a real text, the learner marked words or phrases. For each mark, decide the sense in which the marked text is used in that context.

For every mark in the input, return exactly one entry:
- mark_id: the mark's id.
- marked_text: the marked text copied exactly, character by character.
- sense_id and new_sense: if one of the mark's candidate_senses fits the meaning in this context, return its sense_id and new_sense null. Use only ids from that mark's own list. If none fits, or the list is empty, return sense_id null and new_sense with a short gloss in English (gloss_en) and in Brazilian Portuguese (gloss_pt).
- dictionary_form: the dictionary (lemma) form of the marked text, e.g. societies -> society, 吃了 -> 吃.
- reading: the pronunciation used here, copied exactly from the mark's dictionary_readings; null if that list is empty. If the chosen sense has a reading, return that reading.
- suggested_span: if the marked text belongs to a larger fixed expression in the same sentence that should be studied as one unit (a phrasal verb, idiom or collocation), the larger span copied exactly from the sentence, containing the marked text; otherwise null.
- explanation_pt and explanation_en: one or two short sentences on what the marked text means in this context, in Brazilian Portuguese and in English.
- register: one of ${REGISTERS.join(', ')}.`
}

export function userPrompt(language: LanguageCode, marks: MarkInput[]) {
  return JSON.stringify({
    language,
    marks: marks.map((mark) => ({
      mark_id: mark.markId,
      marked_text: mark.markedText,
      sentence: mark.sentence,
      paragraph: mark.paragraph,
      candidate_senses: mark.candidates.map((candidate) => ({
        sense_id: candidate.id,
        part_of_speech: candidate.partOfSpeech,
        reading: candidate.reading,
        gloss_en: candidate.glossEn,
        gloss_pt: candidate.glossPt,
      })),
      dictionary_readings: mark.readings,
    })),
  })
}

/** JSON Schema da resposta (saída estruturada). */
export const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['marks'],
  properties: {
    marks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'mark_id',
          'marked_text',
          'sense_id',
          'new_sense',
          'dictionary_form',
          'suggested_span',
          'reading',
          'explanation_pt',
          'explanation_en',
          'register',
        ],
        properties: {
          mark_id: { type: 'string' },
          marked_text: { type: 'string' },
          sense_id: { type: ['integer', 'null'] },
          new_sense: {
            anyOf: [
              { type: 'null' },
              {
                type: 'object',
                additionalProperties: false,
                required: ['gloss_en', 'gloss_pt'],
                properties: { gloss_en: { type: 'string' }, gloss_pt: { type: 'string' } },
              },
            ],
          },
          dictionary_form: { type: 'string' },
          suggested_span: { type: ['string', 'null'] },
          reading: { type: ['string', 'null'] },
          explanation_pt: { type: 'string' },
          explanation_en: { type: 'string' },
          register: { type: 'string', enum: [...REGISTERS] },
        },
      },
    },
  },
} as const

/** A forma da resposta, conferida com VineJS (a saída estruturada não basta). */
export const responseValidator = vine.create({
  marks: vine.array(
    vine.object({
      mark_id: vine.string(),
      // sem trim: o trecho precisa voltar idêntico ao texto
      marked_text: vine.string(),
      sense_id: vine.number().withoutDecimals().nullable(),
      new_sense: vine
        .object({
          gloss_en: vine.string().trim().minLength(1).maxLength(300),
          gloss_pt: vine.string().trim().minLength(1).maxLength(300),
        })
        .nullable(),
      dictionary_form: vine.string().trim().minLength(1).maxLength(128),
      suggested_span: vine.string().nullable(),
      reading: vine.string().trim().maxLength(64).nullable(),
      explanation_pt: vine.string().trim().maxLength(1000),
      explanation_en: vine.string().trim().maxLength(1000),
      register: vine.enum(REGISTERS),
    })
  ),
})

export type MarkResult = Infer<typeof responseValidator>['marks'][number]

/** Lê a resposta; null se ela não tem a forma esperada. */
export async function parseResponse(json: unknown): Promise<MarkResult[] | null> {
  try {
    const { marks } = await responseValidator.validate(json)
    return marks
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return null
    throw error
  }
}

/** O que sai de uma marca conferida, pronto para gravar. */
export interface CheckedMark {
  sense: { existingId: number } | { glossEn: string; glossPt: string }
  reading: string | null
  dictionaryForm: string
  explanationPt: string
  explanationEn: string
  register: string
  suggestion: { start: number; end: number } | null
}

/**
 * As conferências do servidor, que a IA não decide:
 * - o trecho marcado volta idêntico ao texto;
 * - o sense_id é um dos candidatos daquela marca (ou um sentido novo, nunca os dois);
 * - a leitura é uma das do dicionário (e a do sentido, quando ele tem);
 * - o trecho sugerido existe no texto e contém a marca.
 * Devolve o motivo da recusa, para o registro e para tentar de novo.
 */
export function checkMark(
  result: MarkResult,
  input: MarkInput,
  body: string
): { ok: true; mark: CheckedMark } | { ok: false; reason: string } {
  if (result.marked_text !== body.slice(input.start, input.end)) {
    return { ok: false, reason: 'trecho diferente do texto' }
  }

  let sense: CheckedMark['sense']
  let senseReading: string | null = null
  if (result.sense_id !== null) {
    if (result.new_sense !== null)
      return { ok: false, reason: 'sentido existente e novo ao mesmo tempo' }
    const candidate = input.candidates.find((item) => item.id === result.sense_id)
    if (!candidate) return { ok: false, reason: 'sense_id fora da lista' }
    sense = { existingId: candidate.id }
    senseReading = candidate.reading
  } else {
    if (result.new_sense === null) return { ok: false, reason: 'sem sentido' }
    sense = { glossEn: result.new_sense.gloss_en, glossPt: result.new_sense.gloss_pt }
  }

  let reading: string | null = null
  if (input.readings.length > 0) {
    if (result.reading === null || !input.readings.includes(result.reading)) {
      return { ok: false, reason: 'leitura fora do dicionário' }
    }
    if (senseReading !== null && result.reading !== senseReading) {
      return { ok: false, reason: 'leitura diferente da do sentido' }
    }
    reading = result.reading
  }

  let suggestion: CheckedMark['suggestion'] = null
  const span = result.suggested_span
  if (span !== null && span !== result.marked_text) {
    suggestion = locateSpan(body, span, input.start, input.end)
    if (!suggestion) return { ok: false, reason: 'trecho sugerido não está no texto' }
  }

  return {
    ok: true,
    mark: {
      sense,
      reading,
      dictionaryForm: result.dictionary_form,
      explanationPt: result.explanation_pt,
      explanationEn: result.explanation_en,
      register: result.register,
      suggestion,
    },
  }
}

/** Onde o trecho sugerido aparece no texto cobrindo a marca, ou null. */
function locateSpan(body: string, span: string, start: number, end: number) {
  if (span.length === 0) return null
  let from = Math.max(0, end - span.length)
  while (from <= start) {
    const index = body.indexOf(span, from)
    if (index === -1 || index > start) return null
    if (index + span.length >= end) return { start: index, end: index + span.length }
    from = index + 1
  }
  return null
}

/** O parágrafo em volta da marca (cortado se for enorme). */
export function paragraphAround(body: string, start: number, end: number, max = 1200) {
  const from = body.lastIndexOf('\n', start - 1) + 1
  const next = body.indexOf('\n', end)
  const to = next === -1 ? body.length : next
  if (to - from <= max) return body.slice(from, to).trim()
  // o que sobra do limite fica metade antes e metade depois da marca
  const room = Math.max(0, max - (end - start))
  const before = Math.floor(room / 2)
  return body.slice(Math.max(from, start - before), Math.min(to, end + room - before)).trim()
}
