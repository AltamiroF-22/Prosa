import { DateTime } from 'luxon'
import type ReviewCard from '#models/review_card'
import type { CardState } from '#services/review/review_engine'

/** Lê do card da frase o estado que o motor entende. */
export function toCardState(card: ReviewCard): CardState {
  return {
    due: card.due.toJSDate(),
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    scheduleStatus: card.scheduleStatus,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
    lastReview: card.lastReview ? card.lastReview.toJSDate() : null,
  }
}

/** Grava no model o estado que o motor devolveu. */
export function applyCardState(card: ReviewCard, state: CardState) {
  card.due = DateTime.fromJSDate(state.due)
  card.stability = state.stability
  card.stabilityFast = state.stabilityFast
  card.difficulty = state.difficulty
  card.reps = state.reps
  card.lapses = state.lapses
  card.state = state.state
  card.scheduleStatus = state.scheduleStatus
  card.scheduledDays = state.scheduledDays
  card.learningStep = state.learningStep
  card.lastReview = state.lastReview ? DateTime.fromJSDate(state.lastReview) : null
}
