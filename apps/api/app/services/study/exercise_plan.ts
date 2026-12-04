import {
  EXERCISE_BLANK,
  getLanguageAdapter,
  type ExerciseView,
  type LanguageCode,
  type LexemeKind,
  type Step,
} from '@prosa/shared'

/**
 * Qual exercício cada card pede, pelo degrau. Código puro: não lê banco
 * nem chama a IA. A IA só escreve as frases dos exercícios que precisam
 * de frase nova (`AI_KINDS`); o degrau e a data são do motor.
 *
 * - 1 reconhecer: a palavra na frase de origem;
 * - 2 tradução (escrever no idioma a partir do português). Nos idiomas com
 *   ditado, uma vez sim, outra não, é ditado da frase de origem;
 * - 3 transformação (negativo, passado…);
 * - 4 lacuna numa frase nova;
 * - 5 e 6 produção livre, sem gabarito.
 */

export const AI_KINDS = ['traducao', 'transformacao', 'lacuna'] as const
export type AiExerciseKind = (typeof AI_KINDS)[number]

export interface ExerciseCard {
  step: Step
  reps: number
  language: LanguageCode
  term: string
  lexemeKind: LexemeKind
  /** A frase de origem (da ocorrência ou o exemplo do card), se houver. */
  sentence: string | null
}

export type Plan = { ai: AiExerciseKind } | { exercise: ExerciseView }

export function planExercise(card: ExerciseCard): Plan {
  const adapter = getLanguageAdapter(card.language)

  if (card.step <= 1) return { exercise: recognize() }
  if (card.step >= 5) return { exercise: free(card) }
  if (card.step === 2) {
    if (adapter.dictation && card.sentence && card.reps % 2 === 1) {
      return { exercise: dictation(card.sentence) }
    }
    return { ai: 'traducao' }
  }
  return { ai: card.step === 3 ? 'transformacao' : 'lacuna' }
}

/**
 * O exercício sem IA para um degrau que pedia frase nova: sem chave, sem
 * crédito ou com a IA falhando, a revisão não trava. Ditado (nos idiomas
 * com ditado) ou lacuna na frase de origem; sem frase, produção livre.
 */
export function fallbackExercise(card: ExerciseCard): ExerciseView {
  const adapter = getLanguageAdapter(card.language)
  if (!card.sentence) return free(card)
  if (adapter.dictation && card.step === 2) return dictation(card.sentence)
  const blank = blankOut(card.sentence, card.term)
  if (!blank) return free(card)
  return {
    id: null,
    kind: 'lacuna',
    source: 'origem',
    instruction: 'Complete a frase',
    prompt: blank.prompt,
    audio: null,
    reference: blank.answer,
    hideTerm: true,
  }
}

function recognize(): ExerciseView {
  return {
    id: null,
    kind: 'reconhecer',
    source: 'origem',
    instruction: 'Reconheça a palavra na frase',
    prompt: 'Primeira aparição — só reconhecer. A produção começa depois.',
    audio: null,
    reference: null,
    hideTerm: false,
  }
}

function free(card: ExerciseCard): ExerciseView {
  const what = card.lexemeKind === 'word' ? 'a palavra' : 'o trecho'
  return {
    id: null,
    kind: 'livre',
    source: 'origem',
    instruction: `Escreva uma frase sua com ${what}`,
    prompt: 'Uma situação sua. Não copie a frase de origem.',
    audio: null,
    reference: null,
    hideTerm: false,
  }
}

function dictation(sentence: string): ExerciseView {
  return {
    id: null,
    kind: 'ditado',
    source: 'origem',
    instruction: 'Ditado — ouça e escreva',
    prompt: 'Ouça quantas vezes precisar. Caderno primeiro, depois aqui.',
    audio: sentence,
    reference: sentence,
    hideTerm: true,
  }
}

/** Minúsculas e apóstrofo reto, sem mudar o comprimento (as posições valem no original). */
function foldCase(text: string) {
  return text.replace(/’/g, "'").toLowerCase()
}

/** Onde o termo aparece na frase, sem contar maiúsculas; null se não aparece. */
export function findTerm(sentence: string, term: string): { start: number; end: number } | null {
  const needle = foldCase(term.trim())
  if (!needle) return null
  const haystack = foldCase(sentence)
  // o comprimento só se mantém quando o toLowerCase não mexe nele
  if (haystack.length !== sentence.length) return null
  const start = haystack.indexOf(needle)
  return start === -1 ? null : { start, end: start + needle.length }
}

/** A frase com o termo trocado pela lacuna, e o que vai na lacuna (como estava na frase). */
export function blankOut(sentence: string, term: string) {
  const at = findTerm(sentence, term)
  if (!at) return null
  return {
    prompt: sentence.slice(0, at.start) + EXERCISE_BLANK + sentence.slice(at.end),
    answer: sentence.slice(at.start, at.end),
  }
}
