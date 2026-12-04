import { test } from '@japa/runner'
import { Rating } from 'ts-fsrs'
import type { Step } from '@prosa/shared'
import {
  FSRS_STATE_LEARNING,
  FSRS_STATE_RELEARNING,
  FSRS_STATE_REVIEW,
  effectiveAnswer,
  newCardState,
  nextStep,
  preview,
  ratingFor,
  review,
  type CardState,
} from '#services/review/review_engine'

const NOW = new Date('2026-03-10T15:00:00Z')
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** Card já em revisão: respondido "limpo" duas vezes, cada uma no vencimento. */
function reviewCard(step: Step = 3): CardState {
  let card = newCardState(NOW)
  for (let i = 0; i < 2; i++) {
    card = review({ card, answer: 'limpo', helpUsed: false, now: card.due }).card
  }
  return { ...card, step }
}

test.group('Motor: degrau', () => {
  test('limpo sobe 1, travei mantém, nao_lembrei desce 1', ({ assert }) => {
    assert.equal(nextStep(2, 'limpo'), 3)
    assert.equal(nextStep(2, 'travei'), 2)
    assert.equal(nextStep(2, 'nao_lembrei'), 1)
  })

  test('não desce abaixo de 1', ({ assert }) => {
    assert.equal(nextStep(1, 'nao_lembrei'), 1)
  })

  test('na revisão não passa do 5', ({ assert }) => {
    assert.equal(nextStep(4, 'limpo'), 5)
    assert.equal(nextStep(5, 'limpo'), 5)
  })

  test('o 6 só vem por cenário: limpo mantém o 6, nao_lembrei desce para 5', ({ assert }) => {
    assert.equal(nextStep(6, 'limpo'), 6)
    assert.equal(nextStep(6, 'travei'), 6)
    assert.equal(nextStep(6, 'nao_lembrei'), 5)
  })

  test('card novo começa no degrau 1 e vence na hora', ({ assert }) => {
    const card = newCardState(NOW)

    assert.equal(card.step, 1)
    assert.equal(card.state, 0)
    assert.equal(card.reps, 0)
    assert.equal(card.due.getTime(), NOW.getTime())
  })

  test('review leva o degrau junto com o FSRS', ({ assert }) => {
    const card = reviewCard(3)
    const at = card.due

    assert.equal(review({ card, answer: 'limpo', helpUsed: false, now: at }).card.step, 4)
    assert.equal(review({ card, answer: 'travei', helpUsed: false, now: at }).card.step, 3)
    assert.equal(review({ card, answer: 'nao_lembrei', helpUsed: false, now: at }).card.step, 2)
  })
})

test.group('Motor: mapeamento para o FSRS', () => {
  test('limpo = Good, travei = Hard, nao_lembrei = Again', ({ assert }) => {
    assert.equal(ratingFor('limpo'), Rating.Good)
    assert.equal(ratingFor('travei'), Rating.Hard)
    assert.equal(ratingFor('nao_lembrei'), Rating.Again)
  })

  test('quanto melhor a resposta, mais longe a próxima data', ({ assert }) => {
    const card = reviewCard()
    const at = card.due
    const due = (answer: 'limpo' | 'travei' | 'nao_lembrei') =>
      review({ card, answer, helpUsed: false, now: at }).card.due.getTime()

    assert.isBelow(due('nao_lembrei'), due('travei'))
    assert.isBelow(due('travei'), due('limpo'))
  })

  test('nao_lembrei conta um lapso e manda o card para reaprendizagem', ({ assert }) => {
    const card = reviewCard()
    const outcome = review({ card, answer: 'nao_lembrei', helpUsed: false, now: card.due })

    assert.equal(card.state, FSRS_STATE_REVIEW)
    assert.equal(outcome.card.state, FSRS_STATE_RELEARNING)
    assert.equal(outcome.card.lapses, card.lapses + 1)
    assert.equal(outcome.card.reps, card.reps + 1)
    assert.equal(outcome.card.lastReview!.getTime(), card.due.getTime())
  })

  test('é puro: não altera o card de entrada e repete o mesmo resultado', ({ assert }) => {
    const card = reviewCard()
    const before = structuredClone(card)

    const first = review({ card, answer: 'limpo', helpUsed: false, now: card.due })
    const second = review({ card, answer: 'limpo', helpUsed: false, now: card.due })

    assert.deepEqual(card, before)
    assert.deepEqual(first, second)
  })
})

test.group('Motor: ajuda', () => {
  test('com ajuda, limpo vira travei; as outras respostas não mudam', ({ assert }) => {
    assert.equal(effectiveAnswer('limpo', true), 'travei')
    assert.equal(effectiveAnswer('travei', true), 'travei')
    assert.equal(effectiveAnswer('nao_lembrei', true), 'nao_lembrei')
    assert.equal(effectiveAnswer('limpo', false), 'limpo')
  })

  test('limpo com ajuda dá a mesma data e o mesmo degrau de um travei', ({ assert }) => {
    const card = reviewCard(3)
    const helped = review({ card, answer: 'limpo', helpUsed: true, now: card.due })
    const stuck = review({ card, answer: 'travei', helpUsed: false, now: card.due })

    assert.equal(helped.effectiveAnswer, 'travei')
    assert.equal(helped.rating, Rating.Hard)
    assert.equal(helped.card.step, 3)
    assert.deepEqual(helped.card, stuck.card)
  })
})

test.group('Motor: nao_lembrei volta na mesma sessão', () => {
  test('card novo esquecido volta em minutos', ({ assert }) => {
    const card = newCardState(NOW)
    const outcome = review({ card, answer: 'nao_lembrei', helpUsed: false, now: NOW })

    assert.equal(outcome.card.state, FSRS_STATE_LEARNING)
    assert.isAtMost(outcome.card.due.getTime() - NOW.getTime(), 10 * MINUTE)
  })

  test('card em revisão esquecido volta ainda hoje, não daqui a dias', ({ assert }) => {
    const card = reviewCard()
    const outcome = review({ card, answer: 'nao_lembrei', helpUsed: false, now: card.due })

    const wait = outcome.card.due.getTime() - card.due.getTime()
    assert.isAbove(wait, 0)
    assert.isBelow(wait, 2 * 60 * MINUTE)
  })

  test('limpo num card novo já manda para dias depois', ({ assert }) => {
    const card = newCardState(NOW)
    const outcome = review({ card, answer: 'limpo', helpUsed: false, now: NOW })

    assert.isAtLeast(outcome.card.due.getTime() - NOW.getTime(), DAY)
  })

  test('a prévia dá a data de cada resposta, igual à da resposta de verdade', ({ assert }) => {
    const card = reviewCard()
    const dates = preview(card, card.due)

    for (const answer of ['limpo', 'travei', 'nao_lembrei'] as const) {
      const real = review({ card, answer, helpUsed: false, now: card.due }).card.due
      assert.equal(dates[answer].getTime(), real.getTime())
    }
    assert.isBelow(dates.nao_lembrei.getTime(), dates.travei.getTime())
    assert.isBelow(dates.travei.getTime(), dates.limpo.getTime())
  })
})
