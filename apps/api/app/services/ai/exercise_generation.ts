import vine, { errors } from '@vinejs/vine'
import type { Infer } from '@vinejs/vine/types'
import { getLanguageAdapter, looseAnswer, type LanguageCode } from '@prosa/shared'
import {
  TRANSFORMATIONS,
  findTerm,
  transformationInstruction,
  type AiExerciseKind,
  type Transformation,
} from '#services/study/exercise_plan'

/**
 * A parte pura da geração de exercícios da revisão: o pedido, o esquema da
 * resposta, a validação e as conferências do servidor. A IA só escreve
 * frases; quem decide o exercício (pelo degrau) é o plano, e a data e o
 * degrau são do motor.
 */

/** Quantas mudanças cada tipo pede. */
const CHANGES: Partial<Record<AiExerciseKind, number>> = { transformacao: 1, reescrita: 2 }

/** Mudanças que não cabem juntas. */
const CLASHES: [Transformation, Transformation][] = [
  ['passado', 'futuro'],
  ['negativo', 'afirmativo'],
]

/** Um card do lote, como vai para a IA. */
export interface ExerciseInput {
  itemId: string
  kind: AiExerciseKind
  term: string
  /** O sentido do card (definição em inglês e/ou português). */
  senseEn: string | null
  sensePt: string | null
  /** A frase de origem. */
  sentence: string | null
}

/** O nome do idioma nos pedidos à IA (em inglês). */
export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  zh: 'Mandarin Chinese (simplified characters)',
}

export function systemPrompt(language: LanguageCode) {
  const name = LANGUAGE_NAMES[language]
  return `You write review exercises for a Brazilian learner of ${name}. Each item is a word or phrase the learner is studying in one specific sense. Every exercise makes the learner produce ${name} in writing, so the sentences must be natural, everyday and short (at most 15 words, or 25 characters in Chinese).

For every item in the input, return exactly one entry:
- item_id: the item's id.
- sentence:
  - kind "traducao_origem": copy source_sentence exactly.
  - any other kind: a new sentence in ${name} that uses the term in the given sense. Copy the term exactly as given, character by character (same form, no inflection). Do not reuse source_sentence.
- translation_pt: a natural Brazilian Portuguese translation of sentence.
- transformations and transformed:
  - kind "transformacao": exactly one change from ${TRANSFORMATIONS.join(', ')} that makes sense for sentence;
  - kind "reescrita": exactly two different changes that combine well (never passado with futuro, nor negativo with afirmativo);
  - transformed: sentence rewritten with those changes, still containing the term exactly. "outro_sujeito" means changing who does the action (I -> she, we -> they).
  - for "traducao_origem" and "traducao": transformations is an empty list and transformed is null.`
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
        required: ['item_id', 'sentence', 'translation_pt', 'transformations', 'transformed'],
        properties: {
          item_id: { type: 'string' },
          sentence: { type: 'string' },
          translation_pt: { type: 'string' },
          transformations: {
            type: 'array',
            items: { type: 'string', enum: [...TRANSFORMATIONS] },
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
      transformations: vine.array(vine.enum(TRANSFORMATIONS)).maxLength(2),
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
  kind: 'traducao' | 'transformacao'
  instruction: string
  prompt: string
  reference: string
}

/**
 * As conferências do servidor:
 * - tradução da frase de origem: a referência é a própria frase de origem;
 * - frase nova: tem o termo (sem contar maiúsculas) e não é a de origem;
 * - transformação: o número certo de mudanças, sem repetir nem brigar entre
 *   si, e a frase reescrita tem o termo e é outra frase.
 * Devolve o exercício montado ou o motivo da recusa.
 */
export function checkExercise(
  result: ExerciseResult,
  input: ExerciseInput,
  language: LanguageCode
): { ok: true; exercise: CheckedExercise } | { ok: false; reason: string } {
  const writeIn = `Escreva em ${getLanguageAdapter(language).ptName}`

  if (input.kind === 'traducao_origem') {
    if (!input.sentence) return { ok: false, reason: 'sem frase de origem' }
    return {
      ok: true,
      exercise: {
        kind: 'traducao',
        instruction: writeIn,
        prompt: result.translation_pt,
        reference: input.sentence,
      },
    }
  }

  if (!findTerm(result.sentence, input.term)) return { ok: false, reason: 'frase sem o termo' }
  if (input.sentence && looseAnswer(result.sentence) === looseAnswer(input.sentence)) {
    return { ok: false, reason: 'frase igual à de origem' }
  }

  if (input.kind === 'traducao') {
    return {
      ok: true,
      exercise: {
        kind: 'traducao',
        instruction: writeIn,
        prompt: result.translation_pt,
        reference: result.sentence,
      },
    }
  }

  const changes = result.transformations
  if (changes.length !== CHANGES[input.kind] || new Set(changes).size !== changes.length) {
    return { ok: false, reason: 'número de mudanças errado' }
  }
  if (CLASHES.some(([a, b]) => changes.includes(a) && changes.includes(b))) {
    return { ok: false, reason: 'mudanças que brigam entre si' }
  }
  if (result.transformed === null || !findTerm(result.transformed, input.term)) {
    return { ok: false, reason: 'frase reescrita sem o termo' }
  }
  if (looseAnswer(result.transformed) === looseAnswer(result.sentence)) {
    return { ok: false, reason: 'frase reescrita igual à original' }
  }
  return {
    ok: true,
    exercise: {
      kind: 'transformacao',
      instruction: transformationInstruction(changes),
      prompt: result.sentence,
      reference: result.transformed,
    },
  }
}
