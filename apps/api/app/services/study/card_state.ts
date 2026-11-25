import { DateTime } from 'luxon'
import type Card from '#models/card'
import type { CardState } from '#services/review/review_engine'

/** Lê do model o estado que o motor entende. */
export function toCardState(card: Card): CardState {
  return {
    step: card.step,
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
export function applyCardState(card: Card, state: CardState) {
  card.step = state.step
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
