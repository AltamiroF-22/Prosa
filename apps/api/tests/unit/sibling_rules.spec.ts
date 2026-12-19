import { test } from '@japa/runner'
import type { ReviewCardKind } from '@prosa/shared'
import {
  FSRS_STATE_LEARNING,
  FSRS_STATE_NEW,
  FSRS_STATE_REVIEW,
} from '#services/review/review_engine'
import {
  isFirm,
  siblingQueue,
  unlockedCards,
  type SiblingCard,
  type SiblingNote,
} from '#services/study/sibling_rules'

/** O dia de estudo de 10/03/2026 em Brasília. */
const DAY = { start: new Date('2026-03-10T03:00:00Z'), end: new Date('2026-03-11T03:00:00Z') }
const YESTERDAY = new Date('2026-03-09T15:00:00Z')
const TODAY = new Date('2026-03-10T15:00:00Z')

let nextId = 1

function card(
  noteId: number,
  kind: ReviewCardKind,
  position: number,
  extra: Partial<SiblingCard> = {}
): SiblingCard {
  return {
    id: nextId++,
    noteId,
    kind,
    position,
    state: FSRS_STATE_NEW,
    stability: 0,
    lastReview: null,
    ...extra,
  }
}

const firm = { state: FSRS_STATE_REVIEW, stability: 10, lastReview: YESTERDAY }
const shaky = { state: FSRS_STATE_REVIEW, stability: 3, lastReview: YESTERDAY }

/** Uma frase pronta: traduzir, três mudanças e criar. */
function fullNote(noteId: number, states: Partial<SiblingCard>[] = []) {
  const kinds: [ReviewCardKind, number][] = [
    ['traduzir', 0],
    ['mudanca', 1],
    ['mudanca', 3],
    ['mudanca', 4],
    ['criar', 100],
  ]
  const cards = kinds.map(([kind, position], i) => card(noteId, kind, position, states[i]))
  return { generating: false, cards } satisfies SiblingNote
}

const ids = (note: SiblingNote, ...indexes: number[]) => indexes.map((i) => note.cards[i].id)
const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b)

test.group('Cards irmãos: liberar aos poucos', () => {
  test('a frase começa com o traduzir e uma mudança', ({ assert }) => {
    const note = fullNote(1)
    assert.deepEqual(sorted(unlockedCards(note)), ids(note, 0, 1))
  })

  test('a próxima mudança se libera quando as de antes estão firmes', ({ assert }) => {
    const onlyTranslation = fullNote(1, [firm, shaky])
    assert.deepEqual(sorted(unlockedCards(onlyTranslation)), ids(onlyTranslation, 0, 1))

    const both = fullNote(2, [firm, firm])
    assert.deepEqual(sorted(unlockedCards(both)), ids(both, 0, 1, 2))

    const three = fullNote(3, [firm, firm, firm])
    assert.deepEqual(sorted(unlockedCards(three)), ids(three, 0, 1, 2, 3))
  })

  test('o criar vem por último, com todos os outros firmes', ({ assert }) => {
    const almost = fullNote(1, [firm, firm, firm, shaky])
    assert.notInclude([...unlockedCards(almost)], almost.cards[4].id)

    const all = fullNote(2, [firm, firm, firm, firm])
    assert.deepEqual(sorted(unlockedCards(all)), ids(all, 0, 1, 2, 3, 4))
  })

  test('card que já saiu de novo não volta a ficar preso', ({ assert }) => {
    // a 2ª mudança começou quando tudo estava firme; depois o traduzir caiu
    const note = fullNote(1, [shaky, firm, { state: FSRS_STATE_LEARNING, lastReview: YESTERDAY }])
    assert.deepEqual(sorted(unlockedCards(note)), ids(note, 0, 1, 2))
  })

  test('a ordem das mudanças é a da nota (position), não a de criação', ({ assert }) => {
    const later = card(1, 'mudanca', 5)
    const earlier = card(1, 'mudanca', 2)
    const translate = card(1, 'traduzir', 0)
    const unlocked = unlockedCards({ generating: false, cards: [later, earlier, translate] })
    assert.deepEqual(
      sorted(unlocked),
      [earlier.id, translate.id].sort((a, b) => a - b)
    )
  })

  test('frase só com o criar (sem IA): o criar já vale; esperando a IA, ainda não', ({
    assert,
  }) => {
    const create = card(1, 'criar', 100)
    assert.deepEqual(sorted(unlockedCards({ generating: false, cards: [create] })), [create.id])
    assert.lengthOf([...unlockedCards({ generating: true, cards: [create] })], 0)
  })

  test('mandarim, sem mudanças: traduzir primeiro, criar depois', ({ assert }) => {
    const translate = card(1, 'traduzir', 0)
    const create = card(1, 'criar', 100)
    assert.deepEqual(sorted(unlockedCards({ generating: false, cards: [translate, create] })), [
      translate.id,
    ])
    translate.state = FSRS_STATE_REVIEW
    translate.stability = 7
    assert.isTrue(isFirm(translate))
    assert.deepEqual(
      sorted(unlockedCards({ generating: false, cards: [translate, create] })),
      [translate.id, create.id].sort((a, b) => a - b)
    )
  })
})

test.group('Cards irmãos: não vêm juntos', () => {
  const queueOf = (...noteList: [number, SiblingNote][]) => new Map(noteList)
  const itemsOf = (...cards: SiblingCard[]) => cards.map((c) => ({ card: c }))
  const result = (items: { card: SiblingCard }[]) => items.map((item) => item.card.id)

  test('um card de cada frase: os irmãos ficam para outro dia', ({ assert }) => {
    const a = fullNote(1, [firm, firm, firm])
    const b = fullNote(2)
    const items = itemsOf(a.cards[0], a.cards[1], b.cards[0], a.cards[2], b.cards[1])

    const queue = siblingQueue(items, queueOf([1, a], [2, b]), DAY)

    assert.deepEqual(result(queue), [a.cards[0].id, b.cards[0].id])
  })

  test('frase que teve card respondido hoje não mostra outro irmão', ({ assert }) => {
    const note = fullNote(1, [{ ...firm, lastReview: TODAY }])
    const queue = siblingQueue(itemsOf(note.cards[1]), queueOf([1, note]), DAY)
    assert.lengthOf(queue, 0)
  })

  test('o card errado hoje volta na mesma sessão, e o irmão continua esperando', ({ assert }) => {
    const note = fullNote(1, [{ state: FSRS_STATE_LEARNING, lastReview: TODAY }])
    // o irmão novo vem antes do que voltou, como na fila (novos, depois "mais tarde")
    const queue = siblingQueue(itemsOf(note.cards[1], note.cards[0]), queueOf([1, note]), DAY)
    assert.deepEqual(result(queue), [note.cards[0].id])
  })

  test('card preso não entra, e o irmão liberado toma o lugar', ({ assert }) => {
    const note = fullNote(1)
    // o criar (preso) vem primeiro na lista
    const queue = siblingQueue(itemsOf(note.cards[4], note.cards[1]), queueOf([1, note]), DAY)
    assert.deepEqual(result(queue), [note.cards[1].id])
  })

  test('o que foi respondido ontem não conta como hoje', ({ assert }) => {
    const note = fullNote(1, [shaky])
    const queue = siblingQueue(itemsOf(note.cards[1]), queueOf([1, note]), DAY)
    assert.deepEqual(result(queue), [note.cards[1].id])
  })

  test('nunca dois cards da mesma frase seguidos', ({ assert }) => {
    const notes = [1, 2, 3].map((id) => fullNote(id, [firm, firm, firm, firm]))
    const items = itemsOf(...notes.flatMap((note) => note.cards))

    const queue = siblingQueue(items, new Map(notes.map((note, i) => [i + 1, note])), DAY)

    assert.lengthOf(queue, 3)
    assert.lengthOf(new Set(queue.map((item) => item.card.noteId)), 3)
  })
})

test.group('Cards irmãos: o primeiro contato (VUL-52)', () => {
  const withPresent = (noteId: number, present: Partial<SiblingCard> = {}) => {
    const note = fullNote(noteId)
    const first = card(noteId, 'apresentar', -1, present)
    return { note: { ...note, cards: [first, ...note.cards] } satisfies SiblingNote, first }
  }

  test('enquanto o primeiro contato é novo, só ele sai (o traduzir espera)', ({ assert }) => {
    const { note, first } = withPresent(1)
    assert.deepEqual(sorted(unlockedCards(note)), [first.id])

    // mesmo numa frase sem IA, com o criar sozinho
    const create = card(2, 'criar', 100)
    const alone = card(2, 'apresentar', -1)
    assert.deepEqual(sorted(unlockedCards({ generating: false, cards: [alone, create] })), [
      alone.id,
    ])
  })

  test('feito hoje, o traduzir se libera mas fica para amanhã (um card por frase por dia)', ({
    assert,
  }) => {
    const { note } = withPresent(1, { state: FSRS_STATE_REVIEW, lastReview: TODAY })
    const translate = note.cards[1]
    assert.include([...unlockedCards(note)], translate.id)

    const today = siblingQueue([{ card: translate }], new Map([[1, note]]), DAY)
    assert.lengthOf(today, 0)

    const { note: yesterday } = withPresent(2, { state: FSRS_STATE_REVIEW, lastReview: YESTERDAY })
    const tomorrow = siblingQueue([{ card: yesterday.cards[1] }], new Map([[2, yesterday]]), DAY)
    assert.deepEqual(queued(tomorrow), [yesterday.cards[1].id])
  })
})

function queued(items: { card: SiblingCard }[]) {
  return items.map((item) => item.card.id)
}
