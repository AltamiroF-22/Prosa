import vine, { errors } from '@vinejs/vine'
import type { Infer } from '@vinejs/vine/types'
import { getLanguageAdapter, looseAnswer, type LanguageCode } from '@prosa/shared'
import { blankOut, findTerm, type AiExerciseKind } from '#services/study/exercise_plan'

/**
 * A parte pura da geração de exercícios da revisão: o pedido, o esquema da
 * resposta, a validação e as conferências do servidor. A IA só escreve
 * frases; quem decide o exercício (pelo degrau) é o plano, e a data e o
 * degrau são do motor.
 */

/** As transformações que a IA pode pedir no degrau 3. */
export const TRANSFORMATIONS = ['negativo', 'afirmativo', 'passado', 'futuro', 'pergunta'] as const
export type Transformation = (typeof TRANSFORMATIONS)[number]

const TRANSFORMATION_INSTRUCTIONS: Record<Transformation, string> = {
  negativo: 'Reescreva no NEGATIVO',
  afirmativo: 'Reescreva no AFIRMATIVO',
  passado: 'Reescreva no PASSADO',
  futuro: 'Reescreva no FUTURO',
  pergunta: 'Reescreva como PERGUNTA',
}

/** Um card do lote, como vai para a IA. */
export interface ExerciseInput {
  itemId: string
  kind: AiExerciseKind
  term: string
  /** O sentido do card (definição em inglês e/ou português). */
  senseEn: string | null
  sensePt: string | null
  /** A frase de origem: o exercício precisa de uma frase nova, não dela. */
  sentence: string | null
}

const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  zh: 'Mandarin Chinese (simplified characters)',
}

export function systemPrompt(language: LanguageCode) {
  return `You write short review exercises for a Brazilian learner of ${LANGUAGE_NAMES[language]}. Each item is a word or phrase the learner is studying in one specific sense.

For every item in the input, return exactly one entry:
- item_id: the item's id.
- sentence: a new, natural, everyday sentence in ${LANGUAGE_NAMES[language]} that uses the term in the given sense. Copy the term exactly as given, character by character (same form, no inflection). Do not reuse the item's source_sentence. Keep it short (at most 15 words, or 25 characters in Chinese).
- translation_pt: the Brazilian Portuguese translation of sentence.
- transformation and transformed: when kind is "transformacao", choose one of ${TRANSFORMATIONS.join(', ')} that makes sense for sentence, and write transformed: sentence rewritten that way, still containing the term exactly. For any other kind, both are null.`
}

export function userPrompt(language: LanguageCode, items: ExerciseInput[]) {
  return JSON.stringify({
    language,
    items: items.map((item) => ({
      item_id: item.itemId,
      kind: item.kind,
      term: item.term,
      sense_en: item.senseEn,
      sense_pt: item.sensePt,
      source_sentence: item.sentence,
    })),
  })
}

/** JSON Schema da resposta (saída estruturada). */
export const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['item_id', 'sentence', 'translation_pt', 'transformation', 'transformed'],
        properties: {
          item_id: { type: 'string' },
          sentence: { type: 'string' },
          translation_pt: { type: 'string' },
          transformation: {
            anyOf: [{ type: 'null' }, { type: 'string', enum: [...TRANSFORMATIONS] }],
          },
          transformed: { type: ['string', 'null'] },
        },
      },
    },
  },
} as const

const responseValidator = vine.create({
  items: vine.array(
    vine.object({
      item_id: vine.string(),
      sentence: vine.string().trim().minLength(1).maxLength(400),
      translation_pt: vine.string().trim().minLength(1).maxLength(400),
      transformation: vine.enum(TRANSFORMATIONS).nullable(),
      transformed: vine.string().trim().minLength(1).maxLength(400).nullable(),
    })
  ),
})

export type ExerciseResult = Infer<typeof responseValidator>['items'][number]

export async function parseResponse(json: unknown): Promise<ExerciseResult[] | null> {
  try {
    const { items } = await responseValidator.validate(json)
    return items
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return null
    throw error
  }
}

/** O exercício pronto para guardar. */
export interface CheckedExercise {
  kind: AiExerciseKind
  instruction: string
  prompt: string
  reference: string
}

/**
 * As conferências do servidor:
 * - a frase tem o termo (sem contar maiúsculas) e não é a de origem;
 * - na transformação, a frase reescrita tem o termo e é outra frase.
 * Devolve o exercício montado ou o motivo da recusa.
 */
export function checkExercise(
  result: ExerciseResult,
  input: ExerciseInput,
  language: LanguageCode
): { ok: true; exercise: CheckedExercise } | { ok: false; reason: string } {
  if (!findTerm(result.sentence, input.term)) return { ok: false, reason: 'frase sem o termo' }
  if (input.sentence && looseAnswer(result.sentence) === looseAnswer(input.sentence)) {
    return { ok: false, reason: 'frase igual à de origem' }
  }

  if (input.kind === 'traducao') {
    return {
      ok: true,
      exercise: {
        kind: 'traducao',
        instruction: `Escreva em ${getLanguageAdapter(language).ptName}`,
        prompt: result.translation_pt,
        reference: result.sentence,
      },
    }
  }

  if (input.kind === 'lacuna') {
    const blank = blankOut(result.sentence, input.term)
    if (!blank) return { ok: false, reason: 'frase sem o termo' }
    return {
      ok: true,
      exercise: {
        kind: 'lacuna',
        instruction: 'Complete a frase',
        prompt: blank.prompt,
        reference: blank.answer,
      },
    }
  }

  if (result.transformation === null || result.transformed === null) {
    return { ok: false, reason: 'transformação faltando' }
  }
  if (!findTerm(result.transformed, input.term)) {
    return { ok: false, reason: 'frase reescrita sem o termo' }
  }
  if (looseAnswer(result.transformed) === looseAnswer(result.sentence)) {
    return { ok: false, reason: 'frase reescrita igual à original' }
  }
  return {
    ok: true,
    exercise: {
      kind: 'transformacao',
      instruction: TRANSFORMATION_INSTRUCTIONS[result.transformation],
      prompt: result.sentence,
      reference: result.transformed,
    },
  }
}
