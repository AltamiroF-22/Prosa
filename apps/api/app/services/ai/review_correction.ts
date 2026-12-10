import vine, { errors } from '@vinejs/vine'
import {
  REVIEW_ANSWERS,
  consistentSuggestion,
  type LanguageCode,
  type ReviewAnswer,
  type ReviewCardKind,
  type ReviewMistake,
} from '@prosa/shared'
import { LANGUAGE_NAMES } from '#services/ai/card_generation'

/**
 * A parte pura da correção da revisão: o pedido à IA, o esquema da resposta
 * e a conferência. A IA corrige o que a pessoa escreveu, explica e sugere
 * como saiu (limpo, travei, não lembrei); quem decide se a resposta é igual
 * à referência (sem IA) é `exactAnswer`, e quem escolhe como saiu é a
 * pessoa. A data é do FSRS.
 */

/** A resposta mais longa que se corrige, em caracteres (o mesmo da tentativa). */
export const MAX_TYPED_CHARS = 500
/** Quantos erros entram, no máximo (o resto é ruído para quem está revisando). */
export const MAX_MISTAKES = 8

/** O card como vai para a IA. */
export interface CorrectionInput {
  kind: ReviewCardKind
  /** O pedido do card, em português ("Passe para a negativa"). */
  instruction: string
  /** O enunciado: a frase em português (traduzir) ou no idioma (mudança, criar). */
  prompt: string
  /** A resposta de referência; null no criar. */
  reference: string | null
  /** A palavra (ou o trecho) que o card treina, e o sentido dela. */
  term: string
  sense: string | null
  /** O que a pessoa escreveu. */
  typed: string
}

export function correctionSystemPrompt(language: LanguageCode) {
  const name = LANGUAGE_NAMES[language]
  return `You correct the written answers of a Brazilian learner of ${name} in a review session. Every card is written production: the learner wrote a sentence in ${name}.

The card kinds are:
- "traduzir": translate "prompt" (Portuguese) into ${name}. "reference" is one good answer, not the only one;
- "mudanca": rewrite "prompt" following "instruction" (make it negative, a question, past…). "reference" is one good answer;
- "criar": write an original sentence using "term" in the given "sense". There is no reference.

Judge "answer":
- correct = true only when it is grammatical, natural, does what the card asks, keeps the meaning, and uses "term" (in a correct form) in the given sense. A different but valid wording counts as correct. Ignore capitalization and missing final punctuation;
- "corrected": the learner's own answer fixed with the fewest changes needed to make it correct and natural. Keep their words and structure whenever possible; do not replace it with the reference. When it is already correct, repeat it as written;
- "mistakes": one item per mistake, in the order they appear. "wrong" is the SMALLEST piece of the learner's answer that is wrong, copied as written: one word or a few words, never the whole sentence ("" when something is missing); "right" is only what goes in its place in "corrected" ("" when the piece must be removed). For a missing word, wrong = "" and right = the missing word ("don't"), not the sentence. "why_pt" is a short reason in Brazilian Portuguese, one sentence ("a contração de do not leva apóstrofo", "erro de grafia", "a negativa de need pede don't antes do verbo"). When the answer did not do the task at all (for example, it repeated the sentence without the change), use one item with wrong = "" and right = "" and say it in why_pt. Cover grammar, spelling, word choice, word order, missing words, punctuation and the wrong sense of the term. Empty when correct;
- "tip_pt": optional, in Brazilian Portuguese: one brief note when the answer is correct but something sounds unnatural, or a general remark the mistakes do not cover. Usually empty;
- "suggested_answer": how the review went, to highlight one of the learner's three buttons (the learner still chooses):
  - "limpo": correct and natural, at most a trivial slip (capitalization, final punctuation);
  - "travei": correct but unnatural or with a small slip, or wrong only in a small detail (one article, one preposition, a spelling mistake) while the structure the card asks for is right;
  - "nao_lembrei": wrong in what the card trains (the change was not made or made wrong, the term is missing or in the wrong sense, the translation misses the meaning), or several mistakes.

Never mention dates or scheduling. Return only the JSON.`
}

export function correctionPrompt(language: LanguageCode, input: CorrectionInput) {
  return JSON.stringify({
    language,
    correct_answer: {
      kind: input.kind,
      instruction: input.instruction,
      prompt: input.prompt,
      reference: input.reference,
      term: input.term,
      sense: input.sense,
      answer: input.typed,
    },
  })
}

/** JSON Schema da resposta (saída estruturada). */
export const CORRECTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['correct', 'corrected', 'mistakes', 'tip_pt', 'suggested_answer'],
  properties: {
    correct: { type: 'boolean' },
    corrected: { type: 'string' },
    mistakes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['wrong', 'right', 'why_pt'],
        properties: {
          wrong: { type: 'string' },
          right: { type: 'string' },
          why_pt: { type: 'string' },
        },
      },
    },
    tip_pt: { type: 'string' },
    suggested_answer: { type: 'string', enum: [...REVIEW_ANSWERS] },
  },
} as const

const correctionValidator = vine.create({
  correct: vine.boolean({ strict: true }),
  corrected: vine
    .string()
    .trim()
    .minLength(1)
    .maxLength(MAX_TYPED_CHARS * 3),
  mistakes: vine.array(
    vine.object({
      wrong: vine.string().trim().maxLength(MAX_TYPED_CHARS),
      right: vine.string().trim().maxLength(MAX_TYPED_CHARS),
      why_pt: vine.string().trim().minLength(1).maxLength(400),
    })
  ),
  tip_pt: vine.string().trim().maxLength(1000).optional(),
  suggested_answer: vine.enum(REVIEW_ANSWERS),
})

export interface Correction {
  correct: boolean
  corrected: string
  mistakes: ReviewMistake[]
  tip: string
  /** A resposta sugerida, de acordo com o veredito (`consistentSuggestion`). */
  suggested: ReviewAnswer
}

/** O trecho "errado" cobre quase a resposta inteira (60% ou mais, com mais de 3 palavras)? */
export function wholeSentence(wrong: string, typed: string) {
  const words = wrong.trim().split(/\s+/).filter(Boolean).length
  return words > 3 && wrong.trim().length >= typed.trim().length * 0.6
}

/**
 * A correção, ou null se a resposta não serve (fora do esquema, sem a frase
 * corrigida). Um erro cujo trecho não está no que a pessoa escreveu fica de
 * fora; errada sem nenhum erro explicado (nem dica) não serve: a pessoa
 * precisa saber o que mudou. A sugestão que contradiz o veredito (certa
 * com "não lembrei", errada com "limpo") vira "travei".
 */
export async function parseCorrection(json: unknown, typed: string): Promise<Correction | null> {
  try {
    const parsed = await correctionValidator.validate(json)
    const plain = typed.toLowerCase()
    const mistakes = parsed.mistakes
      .filter((mistake) => mistake.wrong === '' || plain.includes(mistake.wrong.toLowerCase()))
      .map(({ wrong, right, why_pt: why }) =>
        // o trecho que é quase a frase toda repete a correção de cima: fica só o motivo
        wholeSentence(wrong, typed) ? { wrong: '', right: '', why } : { wrong, right, why }
      )
      .slice(0, MAX_MISTAKES)
    const tip = parsed.tip_pt ?? ''
    if (!parsed.correct && mistakes.length === 0 && tip.length === 0) return null
    return {
      correct: parsed.correct,
      corrected: parsed.corrected,
      mistakes: parsed.correct ? [] : mistakes,
      tip,
      suggested: consistentSuggestion(parsed.correct, parsed.suggested_answer),
    }
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return null
    throw error
  }
}
