import { DefaultScheduler, Rating, type DefaultSchedulerCard, type Grade } from 'ts-fsrs'
import type { ReviewAnswer } from '@prosa/shared'

/**
 * Motor de revisão: código puro, sem banco e sem relógio próprio.
 * Entra o estado do card, a resposta e o instante; sai o novo estado.
 *
 * Só a DATA de volta: vem do FSRS (ts-fsrs 6, modelo FSRS-7). O que o card
 * pede é do tipo dele (traduzir, uma mudança, criar), não do motor.
 */

/** Estado do FSRS que o Prosa guarda em `review_cards`. */
export interface FsrsState {
  due: Date
  stability: number
  stabilityFast: number
  difficulty: number
  reps: number
  lapses: number
  /** 0 New, 1 Learning, 2 Review, 3 Relearning */
  state: number
  scheduleStatus: string
  scheduledDays: number
  learningStep: number
  lastReview: Date | null
}

/** O estado de um card da frase, como o motor o enxerga. */
export type CardState = FsrsState

export interface ReviewInput {
  card: CardState
  answer: ReviewAnswer
  /** O usuário pediu tradução, pinyin ou significado neste card. */
  helpUsed: boolean
  now: Date
}

export interface ReviewOutcome {
  card: CardState
  /** A resposta que valeu para o motor (limpo com ajuda vira travei). */
  effectiveAnswer: ReviewAnswer
  rating: Grade
}

export const FSRS_STATE_NEW = 0
export const FSRS_STATE_LEARNING = 1
export const FSRS_STATE_REVIEW = 2
export const FSRS_STATE_RELEARNING = 3

/**
 * Fuzz desligado: a mesma resposta no mesmo instante dá sempre a mesma
 * data, o que mantém o motor previsível e testável.
 */
const scheduler = await DefaultScheduler({ enableFuzz: false })

const RATING: Record<ReviewAnswer, Grade> = {
  limpo: Rating.Good,
  travei: Rating.Hard,
  nao_lembrei: Rating.Again,
}

/** Com ajuda, um "limpo" conta como "travei". */
export function effectiveAnswer(answer: ReviewAnswer, helpUsed: boolean): ReviewAnswer {
  return helpUsed && answer === 'limpo' ? 'travei' : answer
}

export function ratingFor(answer: ReviewAnswer): Grade {
  return RATING[answer]
}

/** Estado de um card que acabou de ser criado: novo, vence já. */
export function newCardState(now: Date): CardState {
  const card = scheduler.newCard({ now })
  return fromFsrs(card)
}

export function review({ card, answer, helpUsed, now }: ReviewInput): ReviewOutcome {
  const effective = effectiveAnswer(answer, helpUsed)
  const rating = ratingFor(effective)

  const result = scheduler.review({ card: toFsrs(card), grade: rating, now })

  return {
    card: fromFsrs(result.card),
    effectiveAnswer: effective,
    rating,
  }
}

function toFsrs(card: CardState): DefaultSchedulerCard {
  return {
    // O ts-fsrs exige um id, mas não o usa para calcular nada
    cardId: 'prosa',
    dueAt: card.due,
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    scheduleStatus: card.scheduleStatus,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
    lastReviewAt: card.lastReview,
  } as DefaultSchedulerCard
}

function fromFsrs(card: DefaultSchedulerCard): FsrsState {
  return {
    due: new Date(card.dueAt),
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    scheduleStatus: card.scheduleStatus,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
    lastReview: card.lastReviewAt ? new Date(card.lastReviewAt) : null,
  }
}

/**
 * Quando o card voltaria com cada resposta, sem ajuda (a tela mostra o
 * intervalo embaixo de cada botão). Não muda nada: só calcula.
 */
export function preview(card: CardState, now: Date): Record<ReviewAnswer, Date> {
  const at = (answer: ReviewAnswer) => review({ card, answer, helpUsed: false, now }).card.due
  return { limpo: at('limpo'), travei: at('travei'), nao_lembrei: at('nao_lembrei') }
}
