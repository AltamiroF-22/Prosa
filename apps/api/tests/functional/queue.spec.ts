import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import type Card from '#models/card'
import UserLanguageSetting from '#models/user_language_setting'
import { FixedClock } from '#services/clock'
import CardService from '#services/study/card_service'
import QueueService from '#services/study/queue_service'
import { createLexemes, createUser } from '#tests/helpers'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** Meio-dia em Brasília (15h UTC). */
const NOON = new Date('2026-03-10T15:00:00Z')

function setup(at = NOON) {
  const clock = new FixedClock(at)
  return { clock, cards: new CardService(clock), queue: new QueueService(clock) }
}

async function createCards(
  cards: CardService,
  user: { id: number },
  language: 'en' | 'zh',
  count: number,
  prefix?: string
) {
  const lexemes = await createLexemes(language, count, prefix)
  const created: Card[] = []
  for (const lexeme of lexemes) {
    created.push(await cards.create(user, { lexemeId: lexeme.id }))
  }
  return created
}

/** Põe o card em revisão, vencido há `hoursAgo` horas. */
async function makeDue(card: Card, clock: FixedClock, hoursAgo: number) {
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

test.group('Fila do dia', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('vencidos vêm primeiro, do mais atrasado para o menos', async ({ assert }) => {
    const { clock, cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [a, b, c] = await createCards(cards, ana, 'en', 3, 'vencido')
    await createCards(cards, ana, 'en', 2, 'novo')
    await makeDue(a, clock, 2)
    await makeDue(b, clock, 30)
    await makeDue(c, clock, 9)

    const today = await queue.today(ana, 'en')

    assert.deepEqual(
      today.items.map((item) => [item.reason, item.card.lexeme.term]),
      [
        ['due', 'vencido-2'],
        ['due', 'vencido-3'],
        ['due', 'vencido-1'],
        ['new', 'novo-1'],
        ['new', 'novo-2'],
      ]
    )
  })

  test('card que vence mais tarde não entra como vencido', async ({ assert }) => {
    const { clock, cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [card] = await createCards(cards, ana, 'en', 1)
    await makeDue(card, clock, -48)

    const today = await queue.today(ana, 'en')

    assert.lengthOf(today.items, 0)
  })

  test('novos respeitam o limite padrão por idioma: 20 no inglês, 8 no mandarim', async ({
    assert,
  }) => {
    const { cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    await createCards(cards, ana, 'en', 25)
    await createCards(cards, ana, 'zh', 12)

    const en = await queue.today(ana, 'en')
    const zh = await queue.today(ana, 'zh')

    assert.equal(en.newPerDay, 20)
    assert.lengthOf(en.items, 20)
    assert.isTrue(en.items.every((item) => item.card.language === 'en'))
    assert.equal(zh.newPerDay, 8)
    assert.lengthOf(zh.items, 8)
    assert.isTrue(zh.items.every((item) => item.card.language === 'zh'))
  })

  test('o limite escolhido pelo usuário vale só para aquele idioma', async ({ assert }) => {
    const { cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    await createCards(cards, ana, 'en', 10)
    await createCards(cards, ana, 'zh', 10)
    await UserLanguageSetting.create({ userId: ana.id, language: 'en', newPerDay: 3 })

    const en = await queue.today(ana, 'en')
    const zh = await queue.today(ana, 'zh')
    assert.lengthOf(en.items, 3)
    assert.lengthOf(zh.items, 8)
  })

  test('novas já começadas hoje descontam do limite', async ({ assert }) => {
    const { cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const created = await createCards(cards, ana, 'en', 25)

    for (const card of created.slice(0, 3)) {
      await cards.answer(ana, card.id, { answer: 'limpo' })
    }

    const today = await queue.today(ana, 'en')
    assert.equal(today.newRemaining, 17)
    assert.lengthOf(
      today.items.filter((item) => item.reason === 'new'),
      17
    )
  })

  test('a revisão não tem limite', async ({ assert }) => {
    const { clock, cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const created = await createCards(cards, ana, 'en', 30)
    for (const card of created) {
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
    const { clock, cards, queue } = setup(new Date('2026-03-11T02:00:00Z'))
    const ana = await createUser('ana@prosa.test')
    const created = await createCards(cards, ana, 'en', 30)
    for (const card of created.slice(0, 20)) {
      await cards.answer(ana, card.id, { answer: 'limpo' })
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
    const { clock, cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [card] = await createCards(cards, ana, 'en', 1)

    await cards.answer(ana, card.id, { answer: 'nao_lembrei' })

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
    const { clock, cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [card] = await createCards(cards, ana, 'en', 1)
    await makeDue(card, clock, 1)

    await cards.answer(ana, card.id, { answer: 'nao_lembrei' })

    const today = await queue.today(ana, 'en')
    assert.deepEqual(
      today.items.map((item) => [item.reason, item.card.id]),
      [['later', card.id]]
    )
  })

  test('limpo tira o card da fila de hoje', async ({ assert }) => {
    const { clock, cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const [card] = await createCards(cards, ana, 'en', 1)
    await makeDue(card, clock, 1)

    await cards.answer(ana, card.id, { answer: 'limpo' })

    const today = await queue.today(ana, 'en')
    assert.lengthOf(today.items, 0)
  })

  test('isolamento: a fila de B não mostra nada de A', async ({ assert }) => {
    const { clock, cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const created = await createCards(cards, ana, 'en', 3)
    await makeDue(created[0], clock, 5)

    const biaQueue = await queue.today(bia, 'en')

    assert.lengthOf(biaQueue.items, 0)
    assert.equal(biaQueue.newRemaining, 20)
  })

  test('isolamento: novas que A começou não gastam o limite de B', async ({ assert }) => {
    const { cards, queue } = setup()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const anaCards = await createCards(cards, ana, 'en', 5, 'ana')
    await createCards(cards, bia, 'en', 5, 'bia')
    for (const card of anaCards) {
      await cards.answer(ana, card.id, { answer: 'limpo' })
    }

    const anaQueue = await queue.today(ana, 'en')
    const biaQueue = await queue.today(bia, 'en')
    assert.equal(anaQueue.newRemaining, 15)
    assert.equal(biaQueue.newRemaining, 20)
  })
})
