import type { LanguageCode } from './language/adapter.js'
import type { LexemeKind } from './dictionary.js'
import type { SenseView } from './reading.js'
import type { ReviewAnswer, Step } from './study.js'

/**
 * A tela Revisão: a fila do dia com o que cada card precisa para ser
 * mostrado, e o exercício do degrau dele.
 */

/** Por que o card está na fila (ver QueueService). */
export type ReviewReason = 'due' | 'new' | 'later'

/** Um card da fila, pronto para a tela. */
export interface ReviewItem {
  reason: ReviewReason
  card: {
    id: number
    step: Step
    /** Estado do FSRS: 0 novo, 1 aprendendo, 2 revisão, 3 reaprendendo. */
    state: number
    reps: number
    lapses: number
    helpReveals: number
  }
  lexeme: { id: number; term: string; kind: LexemeKind }
  /** O sentido do card, com a definição no idioma da palavra (ou null). */
  sense: SenseView | null
  /** A leitura (IPA ou pinyin), mostrada depois de virar o card. */
  reading: string | null
  /** A frase de origem, com a posição da palavra nela (para destacar). */
  sentence: { text: string; start: number; end: number } | null
  /** O baralho (o texto) de onde a palavra veio. */
  deck: string | null
  /** Em quanto tempo o card volta, em minutos, para cada resposta. */
  intervals: Record<ReviewAnswer, number>
}

/** GET /review?language= */
export interface ReviewQueueView {
  language: LanguageCode
  items: ReviewItem[]
}

/**
 * O exercício do card no degrau dele:
 * - `reconhecer` (degrau 1): a palavra na frase de origem, só reconhecer;
 * - `traducao` (2): a frase em português, para escrever no idioma;
 * - `ditado` (2, nos idiomas com ditado): ouvir a frase e escrever;
 * - `transformacao` (3): reescrever a frase (negativo, passado…);
 * - `lacuna` (4): completar uma frase nova com a palavra;
 * - `livre` (5 e 6): uma frase sua, sem gabarito.
 */
export const EXERCISE_KINDS = [
  'reconhecer',
  'traducao',
  'ditado',
  'transformacao',
  'lacuna',
  'livre',
] as const
export type ExerciseKind = (typeof EXERCISE_KINDS)[number]

/** O que marca a lacuna no enunciado. */
export const EXERCISE_BLANK = '______'

export interface ExerciseView {
  /** Null quando o exercício não fica guardado (reconhecer, livre e os da frase de origem). */
  id: number | null
  kind: ExerciseKind
  /** `ia`: frase nova da IA; `origem`: montado com a frase de origem, sem IA. */
  source: 'ia' | 'origem'
  /** O pedido, em português ("Reescreva no NEGATIVO"). */
  instruction: string
  /** O enunciado (no ditado, só a orientação: a frase não aparece). */
  prompt: string
  /** O que tocar no ditado. */
  audio: string | null
  /** A resposta de referência; null na produção livre. */
  reference: string | null
  /** Esconder a palavra até conferir (ditado). */
  hideTerm: boolean
}

/** POST /review/exercises: o exercício de cada card pedido. */
export interface ReviewExercises {
  exercises: { cardId: number; exercise: ExerciseView }[]
}
