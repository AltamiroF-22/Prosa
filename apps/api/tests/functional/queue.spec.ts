import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import type ReviewCard from '#models/review_card'
import UserLanguageSetting from '#models/user_language_setting'
import { FixedClock } from '#services/clock'
import QueueService from '#services/study/queue_service'
import ReviewCardService from '#services/study/review_card_service'
import { createNotes, createUser } from '#tests/helpers'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** Meio-dia em Brasília (15h UTC). */
const NOON = new Date('2026-03-10T15:00:00Z')

function setup(at = NOON) {
  const clock = new FixedClock(at)
  return { clock, answers: new ReviewCardService(clock), queue: new QueueService(clock) }
}

/** Põe o card da frase em revisão, vencido há `hoursAgo` horas. */
async function makeDue(card: ReviewCard, clock: FixedClock, hoursAgo: number) {
  card.state = 2
  card.scheduleStatus = 'review'
  card.reps = 3
  card.stability = 10
  card.stabilityFast = 8
  card.difficulty = 5
  card.due = DateTime.fromJSDate(new Date(clock.now().getTime() - hoursAgo * HOUR))
  card.lastReview = card.due.minus({ days: 10 })
  await card.save()
}

/** Os cards (um por nota) das notas criadas. */
const firstCards = (notes: Awaited<ReturnType<typeof createNotes>>) =>
  notes.map((note) => note.reviewCards[0])

test.group('Fila do dia', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('vencidos vêm primeiro, do mais atrasado para o menos', async ({ assert }) => {
    const { clock, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [a, b, c] = firstCards(await createNotes(ana, 'en', 3, { prefix: 'vencido' }))
    const fresh = firstCards(await createNotes(ana, 'en', 2, { prefix: 'novo' }))
    await makeDue(a, clock, 2)
    await makeDue(b, clock, 30)
    await makeDue(c, clock, 9)

    const today = await queue.today(ana, 'en')

    assert.deepEqual(
      today.items.map((item) => [item.reason, item.card.id]),
      [
        ['due', b.id],
        ['due', c.id],
        ['due', a.id],
        ['new', fresh[0].id],
        ['new', fresh[1].id],
      ]
    )
  })

  test('card que vence mais tarde não entra como vencido', async ({ assert }) => {
    const { clock, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [card] = firstCards(await createNotes(ana, 'en', 1))
    await makeDue(card, clock, -48)

    const today = await queue.today(ana, 'en')

    assert.lengthOf(today.items, 0)
  })

  test('o limite de novas conta frases, não cards: 20 no inglês, 8 no mandarim', async ({
    assert,
  }) => {
    const { queue } = setup()
    const ana = await createUser('ana@prosa.test')
    await createNotes(ana, 'en', 25, { cardsPerNote: 3 })
    await createNotes(ana, 'zh', 12, { cardsPerNote: 2 })

    const en = await queue.today(ana, 'en')
    const zh = await queue.today(ana, 'zh')

    assert.equal(en.newPerDay, 20)
    // 20 frases, um card de cada (os irmãos não vêm juntos)
    assert.lengthOf(en.items, 20)
    assert.lengthOf(new Set(en.items.map((item) => item.card.noteId)), 20)
    assert.isTrue(en.items.every((item) => item.card.language === 'en'))
    assert.equal(zh.newPerDay, 8)
    assert.lengthOf(zh.items, 8)
    assert.isTrue(zh.items.every((item) => item.card.language === 'zh'))
  })

  test('irmãos não vêm juntos: de cada frase nova, só o primeiro card da nota', async ({
    assert,
  }) => {
    const { queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [first, second] = await createNotes(ana, 'en', 2, { cardsPerNote: 2 })

    const today = await queue.today(ana, 'en')

    assert.deepEqual(
      today.items.map((item) => item.card.id),
      [first.reviewCards[0].id, second.reviewCards[0].id]
    )
  })

  test('uma frase nova não despeja os cards no mesmo dia: um por dia, liberados aos poucos', async ({
    assert,
  }) => {
    const { clock, answers, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    // traduzir, negativa, pergunta, passado
    const [{ reviewCards }] = await createNotes(ana, 'en', 1, { cardsPerNote: 4 })
    const [translate, negative, question] = reviewCards
    const ids = async () => {
      const { items } = await queue.today(ana, 'en')
      return items.map((item) => item.card.id)
    }

    assert.deepEqual(await ids(), [translate.id])
    // FSRS-7: o card novo com "limpo" ainda passa por um passo de minutos, ainda hoje
    await answers.answer(ana, translate.id, { answer: 'limpo' })
    for (const id of await ids()) await answers.answer(ana, id, { answer: 'limpo' })
    // respondido hoje, a negativa (irmã) espera o dia seguinte
    assert.notInclude(await ids(), negative.id)

    clock.advance(24 * HOUR)
    assert.deepEqual(await ids(), [negative.id])

    // a pergunta só se libera quando o traduzir e a negativa estão firmes
    clock.advance(24 * HOUR)
    for (const card of [translate, negative]) {
      await makeDue(card, clock, -24 * 30)
      card.stability = 3
      await card.save()
    }
    assert.deepEqual(await ids(), [])
    for (const card of [translate, negative]) {
      card.stability = 10
      await card.save()
    }
    assert.deepEqual(await ids(), [question.id])
  })

  test('o erro volta na mesma sessão; o irmão vencido fica para o dia seguinte', async ({
    assert,
  }) => {
    const { clock, answers, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [{ reviewCards }] = await createNotes(ana, 'en', 1, { cardsPerNote: 2 })
    const [translate, negative] = reviewCards
    await makeDue(translate, clock, 3)
    await makeDue(negative, clock, 2)

    const first = await queue.today(ana, 'en')
    assert.deepEqual(
      first.items.map((item) => [item.reason, item.card.id]),
      [['due', translate.id]]
    )

    // o errado volta ainda hoje; a negativa, irmã dele, não
    await answers.answer(ana, translate.id, { answer: 'nao_lembrei' })
    const again = await queue.today(ana, 'en')
    assert.deepEqual(
      again.items.map((item) => item.card.id),
      [translate.id]
    )

    clock.advance(24 * HOUR)
    const tomorrow = await queue.today(ana, 'en')
    assert.include(
      tomorrow.items.map((item) => item.card.id),
      negative.id
    )
    assert.lengthOf(tomorrow.items, 1)
  })

  test('a frase esperando a IA não entra como nova nem gasta o limite', async ({ assert }) => {
    const { queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [waiting, ready] = await createNotes(ana, 'en', 2)
    waiting.note.status = 'gerando'
    await waiting.note.save()
    await UserLanguageSetting.create({ userId: ana.id, language: 'en', newPerDay: 1 })

    const today = await queue.today(ana, 'en')

    assert.deepEqual(
      today.items.map((item) => item.card.id),
      [ready.reviewCards[0].id]
    )
  })

  test('o iniciante tem um limite menor de frases novas', async ({ assert }) => {
    const { queue } = setup()
    const ana = await createUser('ana@prosa.test')
    await createNotes(ana, 'zh', 10)
    await UserLanguageSetting.create({ userId: ana.id, language: 'zh', level: 'iniciante' })

    const zh = await queue.today(ana, 'zh')
    assert.equal(zh.newPerDay, 5)
    assert.lengthOf(zh.items, 5)
  })

  test('o limite escolhido pelo usuário vale só para aquele idioma', async ({ assert }) => {
    const { queue } = setup()
    const ana = await createUser('ana@prosa.test')
    await createNotes(ana, 'en', 10)
    await createNotes(ana, 'zh', 10)
    await UserLanguageSetting.create({ userId: ana.id, language: 'en', newPerDay: 3 })

    const en = await queue.today(ana, 'en')
    const zh = await queue.today(ana, 'zh')
    assert.lengthOf(en.items, 3)
    assert.lengthOf(zh.items, 8)
  })

  test('frases começadas hoje descontam do limite, e os outros cards delas vêm amanhã', async ({
    assert,
  }) => {
    const { clock, answers, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const notes = await createNotes(ana, 'en', 25, { cardsPerNote: 2 })

    // responder um card de cada uma das 3 primeiras frases começa as 3
    for (const note of notes.slice(0, 3)) {
      await answers.answer(ana, note.reviewCards[0].id, { answer: 'limpo' })
    }

    const today = await queue.today(ana, 'en')
    assert.equal(today.newRemaining, 17)
    const fresh = today.items.filter((item) => item.reason === 'new')
    // só o 1º card de 17 frases novas: o 2º card das 3 começadas é irmão de um respondido hoje
    assert.lengthOf(fresh, 17)
    assert.isTrue(fresh.every((item) => item.card.position === 0))

    clock.advance(24 * HOUR)
    const { items: next } = await queue.today(ana, 'en')
    const tomorrow = next.filter((item) => item.reason === 'new')
    assert.deepEqual(
      tomorrow.slice(0, 3).map((item) => item.card.id),
      notes.slice(0, 3).map((note) => note.reviewCards[1].id)
    )
  })

  test('responder outro card de uma frase já começada não gasta o limite de novo', async ({
    assert,
  }) => {
    const { answers, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [note] = await createNotes(ana, 'en', 1, { cardsPerNote: 3 })

    for (const card of note.reviewCards) await answers.answer(ana, card.id, { answer: 'limpo' })

    const today = await queue.today(ana, 'en')
    assert.equal(today.newRemaining, 19)
  })

  test('a revisão não tem limite', async ({ assert }) => {
    const { clock, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    for (const card of firstCards(await createNotes(ana, 'en', 30))) {
      await makeDue(card, clock, 1)
    }

    const today = await queue.today(ana, 'en')

    assert.lengthOf(
      today.items.filter((item) => item.reason === 'due'),
      30
    )
  })

  test('o limite de novas renova na virada do dia, à meia-noite de Brasília', async ({
    assert,
  }) => {
    // 23h de Brasília (02h UTC do dia seguinte)
    const { clock, answers, queue } = setup(new Date('2026-03-11T02:00:00Z'))
    const ana = await createUser('ana@prosa.test')
    const notes = await createNotes(ana, 'en', 30)
    for (const card of firstCards(notes.slice(0, 20))) {
      await answers.answer(ana, card.id, { answer: 'limpo' })
    }

    // 23h50: ainda o mesmo dia, o limite acabou
    clock.set(new Date('2026-03-11T02:50:00Z'))
    const sameDay = await queue.today(ana, 'en')
    assert.equal(sameDay.newRemaining, 0)

    // 00h10: dia novo, limite cheio de novo
    clock.set(new Date('2026-03-11T03:10:00Z'))
    const nextDay = await queue.today(ana, 'en')
    assert.equal(nextDay.newRemaining, 20)
    assert.lengthOf(
      nextDay.items.filter((item) => item.reason === 'new'),
      10
    )
  })

  test('nao_lembrei num card novo: volta na mesma sessão', async ({ assert }) => {
    const { clock, answers, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [card] = firstCards(await createNotes(ana, 'en', 1))

    await answers.answer(ana, card.id, { answer: 'nao_lembrei' })

    // logo depois, o card aparece no fim da fila, para daqui a pouco
    const rightAfter = await queue.today(ana, 'en')
    assert.deepEqual(
      rightAfter.items.map((item) => [item.reason, item.card.id]),
      [['later', card.id]]
    )

    // alguns minutos depois, já está vencido
    clock.advance(10 * MINUTE)
    const later = await queue.today(ana, 'en')
    assert.deepEqual(
      later.items.map((item) => [item.reason, item.card.id]),
      [['due', card.id]]
    )
  })

  test('nao_lembrei num card em revisão: volta na mesma sessão', async ({ assert }) => {
    const { clock, answers, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [card] = firstCards(await createNotes(ana, 'en', 1))
    await makeDue(card, clock, 1)

    await answers.answer(ana, card.id, { answer: 'nao_lembrei' })

    const today = await queue.today(ana, 'en')
    assert.deepEqual(
      today.items.map((item) => [item.reason, item.card.id]),
      [['later', card.id]]
    )
  })

  test('limpo tira o card da fila de hoje', async ({ assert }) => {
    const { clock, answers, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [card] = firstCards(await createNotes(ana, 'en', 1))
    await makeDue(card, clock, 1)

    await answers.answer(ana, card.id, { answer: 'limpo' })

    const today = await queue.today(ana, 'en')
    assert.lengthOf(today.items, 0)
  })

  test('nota arquivada e sentido arquivado ou sabido saem da fila', async ({ assert }) => {
    const { clock, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [archivedNote, archivedCard, known, kept] = await createNotes(ana, 'en', 4)
    for (const { reviewCards } of [archivedNote, archivedCard, known, kept]) {
      await makeDue(reviewCards[0], clock, 1)
    }
    archivedNote.note.archivedAt = DateTime.fromJSDate(clock.now())
    await archivedNote.note.save()
    archivedCard.card.archivedAt = DateTime.fromJSDate(clock.now())
    await archivedCard.card.save()
    known.card.knownAt = DateTime.fromJSDate(clock.now())
    await known.card.save()

    const today = await queue.today(ana, 'en')

    assert.deepEqual(
      today.items.map((item) => item.card.id),
      [kept.reviewCards[0].id]
    )
  })

  test('isolamento: a fila de B não mostra nada de A', async ({ assert }) => {
    const { clock, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [card] = firstCards(await createNotes(ana, 'en', 3))
    await makeDue(card, clock, 5)

    const biaQueue = await queue.today(bia, 'en')

    assert.lengthOf(biaQueue.items, 0)
    assert.equal(biaQueue.newRemaining, 20)
  })

  test('isolamento: frases que A começou não gastam o limite de B', async ({ assert }) => {
    const { answers, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const anaNotes = await createNotes(ana, 'en', 5, { prefix: 'ana' })
    await createNotes(bia, 'en', 5, { prefix: 'bia' })
    for (const card of firstCards(anaNotes)) {
      await answers.answer(ana, card.id, { answer: 'limpo' })
    }

    const anaQueue = await queue.today(ana, 'en')
    const biaQueue = await queue.today(bia, 'en')
    assert.equal(anaQueue.newRemaining, 15)
    assert.equal(biaQueue.newRemaining, 20)
  })

  test('isolamento: B não responde o card da frase de A (404) e nada muda', async ({ assert }) => {
    const { answers } = setup()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [card] = firstCards(await createNotes(ana, 'en', 1))

    await assert.rejects(() => answers.answer(bia, card.id, { answer: 'limpo' }))
    await card.refresh()
    assert.equal(card.reps, 0)
  })
})
