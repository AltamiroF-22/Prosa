import { DefaultScheduler, Rating, type DefaultSchedulerCard, type Grade } from 'ts-fsrs'
import { MAX_REVIEW_STEP, MIN_STEP, type ReviewAnswer, type Step } from '@prosa/shared'

/**
 * Motor de revisão: código puro, sem banco e sem relógio próprio.
 * Entra o estado do card, a resposta e o instante; sai o novo estado.
 *
 * Duas decisões independentes:
 * - a DATA de volta vem do FSRS (ts-fsrs 6, modelo FSRS-7);
 * - o DEGRAU (1 a 6) diz qual exercício o card pede.
 */

/** Estado do FSRS que o Prosa guarda em `cards`. */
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

export interface CardState extends FsrsState {
  step: Step
}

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

/** Com ajuda, um "limpo" conta como "travei", para o FSRS e para o degrau. */
export function effectiveAnswer(answer: ReviewAnswer, helpUsed: boolean): ReviewAnswer {
  return helpUsed && answer === 'limpo' ? 'travei' : answer
}

export function ratingFor(answer: ReviewAnswer): Grade {
  return RATING[answer]
}

/**
 * limpo sobe 1, travei mantém, nao_lembrei desce 1. Mínimo 1; a revisão
 * não passa do 5. Um card que já está no 6 (alcançado por cenário) não
 * sobe nem desce por "limpo"; desce para 5 com "nao_lembrei".
 */
export function nextStep(step: Step, answer: ReviewAnswer): Step {
  if (answer === 'travei') return step
  if (answer === 'nao_lembrei') return Math.max(MIN_STEP, step - 1) as Step
  return (step >= MAX_REVIEW_STEP ? step : step + 1) as Step
}

/** Estado de um card que acabou de ser criado: novo, degrau 1, vence já. */
export function newCardState(now: Date): CardState {
  const card = scheduler.newCard({ now })
  return { ...fromFsrs(card), step: MIN_STEP }
}

export function review({ card, answer, helpUsed, now }: ReviewInput): ReviewOutcome {
  const effective = effectiveAnswer(answer, helpUsed)
  const rating = ratingFor(effective)

  const result = scheduler.review({ card: toFsrs(card), grade: rating, now })

  return {
    card: { ...fromFsrs(result.card), step: nextStep(card.step, effective) },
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
