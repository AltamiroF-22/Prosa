import {
  getLanguageAdapter,
  type ExerciseView,
  type LanguageCode,
  type LexemeKind,
  type Step,
} from '@prosa/shared'

/**
 * Qual exercício cada card pede, pelo degrau. Código puro: não lê banco
 * nem chama a IA. Todo degrau pede produção escrita (esforço de lembrar e
 * montar a frase), nunca só reconhecer ou completar lacuna:
 *
 * - 1 traduzir a frase de origem: ela em português, para escrever no idioma;
 * - 2 traduzir uma frase nova. Nos idiomas com ditado, uma vez sim, outra
 *   não, é ditado da frase de origem;
 * - 3 transformar uma frase nova com UMA mudança (passado, futuro…);
 * - 4 reescrever uma frase nova com DUAS mudanças juntas;
 * - 5 e 6 produção livre, sem gabarito.
 *
 * A IA só escreve as frases (tradução, frase nova, reescrita); o degrau e a
 * data são do motor.
 */

export const AI_KINDS = ['traducao_origem', 'traducao', 'transformacao', 'reescrita'] as const
export type AiExerciseKind = (typeof AI_KINDS)[number]

/** As mudanças que uma transformação pode pedir. */
export const TRANSFORMATIONS = [
  'passado',
  'futuro',
  'negativo',
  'afirmativo',
  'pergunta',
  'outro_sujeito',
] as const
export type Transformation = (typeof TRANSFORMATIONS)[number]

const TRANSFORMATION_TEXT: Record<Transformation, string> = {
  passado: 'no PASSADO',
  futuro: 'no FUTURO',
  negativo: 'no NEGATIVO',
  afirmativo: 'no AFIRMATIVO',
  pergunta: 'como PERGUNTA',
  outro_sujeito: 'com OUTRO SUJEITO',
}

/** "Reescreva no PASSADO e como PERGUNTA". */
export function transformationInstruction(changes: readonly Transformation[], what = '') {
  const target = what ? ` ${what}` : ''
  return `Reescreva${target} ${changes.map((change) => TRANSFORMATION_TEXT[change]).join(' e ')}`
}

/** Sem IA, a reescrita da frase de origem gira entre estas mudanças. */
const FALLBACK_CHANGES: Transformation[] = ['passado', 'negativo', 'pergunta', 'futuro']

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

  if (card.step >= 5) return { exercise: free(card) }
  if (card.step <= 1) return card.sentence ? { ai: 'traducao_origem' } : { ai: 'traducao' }
  if (card.step === 2) {
    if (adapter.dictation && card.sentence && card.reps % 2 === 1) {
      return { exercise: dictation(card.sentence) }
    }
    return { ai: 'traducao' }
  }
  return { ai: card.step === 3 ? 'transformacao' : 'reescrita' }
}

/**
 * O exercício sem IA (sem chave, sem crédito ou com a IA falhando): a
 * revisão não trava e continua pedindo esforço. Ditado no degrau 2 dos
 * idiomas com ditado; senão reescrever a frase de origem com uma mudança
 * (sem gabarito: a pessoa se avalia); sem frase, produção livre.
 */
export function fallbackExercise(card: ExerciseCard): ExerciseView {
  const adapter = getLanguageAdapter(card.language)
  if (!card.sentence) return free(card)
  if (adapter.dictation && card.step === 2) return dictation(card.sentence)
  const changes =
    card.step >= 4
      ? [FALLBACK_CHANGES[card.reps % 4], FALLBACK_CHANGES[(card.reps + 2) % 4]]
      : [FALLBACK_CHANGES[card.reps % 4]]
  return {
    id: null,
    kind: 'transformacao',
    source: 'origem',
    instruction: transformationInstruction(changes, 'a frase'),
    prompt: card.sentence,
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
