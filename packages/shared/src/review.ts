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
 * O exercício do card. Todos pedem produção escrita, nunca só reconhecer
 * ou completar lacuna:
 * - `traducao`: a frase em português, para escrever no idioma (degrau 1,
 *   a frase de origem; degrau 2, uma frase nova);
 * - `ditado`: ouvir a frase e escrever (nos idiomas com ditado);
 * - `transformacao`: reescrever a frase com uma mudança (degrau 3) ou duas
 *   (degrau 4): passado, futuro, negativo, pergunta, outro sujeito;
 * - `livre` (5 e 6): uma frase sua, sem gabarito.
 */
export const EXERCISE_KINDS = ['traducao', 'ditado', 'transformacao', 'livre'] as const
export type ExerciseKind = (typeof EXERCISE_KINDS)[number]

export interface ExerciseView {
  /** Null quando o exercício não fica guardado (ditado, livre e os sem IA). */
  id: number | null
  kind: ExerciseKind
  /** `ia`: escrito pela IA; `origem`: montado com a frase de origem, sem IA. */
  source: 'ia' | 'origem'
  /** O pedido, em português ("Reescreva no NEGATIVO"). */
  instruction: string
  /** O enunciado (no ditado, só a orientação: a frase não aparece). */
  prompt: string
  /** O que tocar no ditado. */
  audio: string | null
  /** A resposta de referência; null quando não há gabarito (livre, reescrita sem IA). */
  reference: string | null
  /** Esconder a palavra até conferir (no ditado, ela daria a resposta). */
  hideTerm: boolean
}

/** POST /review/exercises: o exercício de cada card pedido. */
export interface ReviewExercises {
  exercises: { cardId: number; exercise: ExerciseView }[]
}
