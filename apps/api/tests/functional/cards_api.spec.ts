import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import Card from '#models/card'
import Attempt from '#models/attempt'
import Lexeme from '#models/lexeme'
import LexemeReading from '#models/lexeme_reading'
import Clock, { FixedClock } from '#services/clock'
import { createLexemes, createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

/** Corpo da resposta. Os tipos gerados não enxergam as relações carregadas. */
const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

/** A API devolve datas com fuso (+00:00); compara o instante. */
const iso = (value: string) => new Date(value).toISOString()

test.group('API de estudo', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restore(Clock)
  })

  test('tudo exige login', async ({ client }) => {
    const queue = await client.get('/queue').qs({ language: 'en' })
    const create = await client.post('/cards').json({ lexemeId: 1 })
    const answer = await client.post('/cards/1/answer').json({ answer: 'limpo' })

    queue.assertStatus(401)
    create.assertStatus(401)
    answer.assertStatus(401)
  })

  test('POST /cards cria um card novo no degrau 1, com o lexema', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const [lexeme] = await createLexemes('zh', 1)
    await LexemeReading.create({
      lexemeId: lexeme.id,
      language: 'zh',
      reading: 'le',
      isPrimary: true,
    })

    const response = await client
      .post('/cards')
      .json({ lexemeId: lexeme.id, example: '我吃了。' })
      .loginAs(ana)

    response.assertStatus(201)
    const card = data(response)
    assert.equal(card.lexemeId, lexeme.id)
    assert.equal(card.language, 'zh')
    assert.equal(card.step, 1)
    assert.equal(card.state, 0)
    assert.equal(card.example, '我吃了。')
    assert.equal(iso(card.due), NOON.toISOString())
    assert.deepEqual(card.lexeme.readings, [{ reading: 'le', isPrimary: true }])
  })

  test('POST /cards recusa lexema inexistente e card repetido', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    const [lexeme] = await createLexemes('en', 1)

    const missing = await client.post('/cards').json({ lexemeId: 999_999 }).loginAs(ana)
    missing.assertStatus(422)
    missing.assertBodyContains({ errors: [{ field: 'lexemeId' }] })

    const first = await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(ana)
    first.assertStatus(201)
    const again = await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(ana)
    again.assertStatus(422)
    again.assertBodyContains({ errors: [{ field: 'lexemeId' }] })
  })

  test('GET /queue valida o idioma', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')

    const missing = await client.get('/queue').loginAs(ana)
    const unknown = await client
      .get('/queue')
      .qs({ language: 'pt' } as never)
      .loginAs(ana)

    missing.assertStatus(422)
    unknown.assertStatus(422)
  })

  test('GET /queue devolve os cards do dia com o lexema', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const [lexeme] = await createLexemes('en', 1)
    await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(ana)

    const response = await client.get('/queue').qs({ language: 'en' }).loginAs(ana)

    response.assertStatus(200)
    const body = data(response)
    assert.equal(body.language, 'en')
    assert.equal(body.newPerDay, 20)
    assert.equal(body.newRemaining, 20)
    assert.lengthOf(body.items, 1)
    assert.equal(body.items[0].reason, 'new')
    assert.equal(body.items[0].card.lexeme.term, lexeme.term)
    // só os campos públicos: nada de user_id nem do estado interno do FSRS
    assert.notProperty(body.items[0].card, 'userId')
    assert.notProperty(body.items[0].card, 'stability')
  })

  test('POST /cards/:id/answer registra a tentativa e devolve o card novo', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [lexeme] = await createLexemes('en', 1)
    const created = await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(ana)
    const cardId = data(created).id

    const response = await client
      .post(`/cards/${cardId}/answer`)
      .json({ answer: 'limpo', typed: 'en-1', elapsedMs: 4200 })
      .loginAs(ana)

    response.assertStatus(200)
    const { card, attempt } = data(response)
    assert.equal(card.step, 2)
    assert.equal(card.reps, 1)
    assert.isAbove(new Date(card.due).getTime(), NOON.getTime())
    assert.equal(attempt.answer, 'limpo')
    assert.equal(attempt.typed, 'en-1')
    assert.isFalse(attempt.helpUsed)
    assert.equal(attempt.stepBefore, 1)
    assert.equal(attempt.stepAfter, 2)
    assert.equal(iso(attempt.dueBefore), NOON.toISOString())
    assert.equal(attempt.dueAfter, card.due)
    assert.equal(attempt.elapsedMs, 4200)
    // a data da tentativa vem do relógio injetado, não da hora real
    assert.equal(iso(attempt.createdAt), NOON.toISOString())
  })

  test('limpo com ajuda conta como travei e fica registrado', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const [lexeme] = await createLexemes('en', 1)
    const created = await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(ana)
    const cardId = data(created).id

    const response = await client
      .post(`/cards/${cardId}/answer`)
      .json({ answer: 'limpo', helpUsed: true })
      .loginAs(ana)

    response.assertStatus(200)
    const { card, attempt } = data(response)
    assert.equal(attempt.answer, 'limpo')
    assert.isTrue(attempt.helpUsed)
    assert.equal(attempt.stepAfter, 1)
    assert.equal(card.step, 1)
    assert.equal(card.helpReveals, 1)
  })

  test('POST /cards/:id/answer valida a resposta', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    const [lexeme] = await createLexemes('en', 1)
    const created = await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(ana)

    const response = await client
      .post(`/cards/${data(created).id}/answer`)
      .json({ answer: 'facil' } as never)
      .loginAs(ana)

    response.assertStatus(422)
    response.assertBodyContains({ errors: [{ field: 'answer' }] })
  })

  test('isolamento: B não cria card com o lexema que é de A', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const anaLexeme = await Lexeme.create({
      language: 'en',
      term: 'gobbledygook',
      sense: '',
      kind: 'word',
      level: null,
      frequencyRank: null,
      ownerUserId: ana.id,
    })

    const asBia = await client.post('/cards').json({ lexemeId: anaLexeme.id }).loginAs(bia)
    const asAna = await client.post('/cards').json({ lexemeId: anaLexeme.id }).loginAs(ana)

    asBia.assertStatus(422)
    asBia.assertBodyContains({ errors: [{ field: 'lexemeId' }] })
    asAna.assertStatus(201)
  })

  test('isolamento: B não vê os cards de A na fila', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [lexeme] = await createLexemes('en', 1)
    await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(ana)

    const response = await client.get('/queue').qs({ language: 'en' }).loginAs(bia)

    response.assertStatus(200)
    assert.lengthOf(data(response).items, 0)
  })

  test('isolamento: B não responde card de A (404) e nada muda', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [lexeme] = await createLexemes('en', 1)
    const created = await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(ana)
    const cardId = data(created).id

    const response = await client
      .post(`/cards/${cardId}/answer`)
      .json({ answer: 'limpo' })
      .loginAs(bia)

    response.assertStatus(404)
    const card = await Card.findOrFail(cardId)
    assert.equal(card.step, 1)
    assert.equal(card.reps, 0)
    assert.lengthOf(await Attempt.all(), 0)
  })

  test('isolamento: a mesma palavra vira um card separado para cada usuário', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [lexeme] = await createLexemes('en', 1)

    const anaCard = await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(ana)
    const biaCard = await client.post('/cards').json({ lexemeId: lexeme.id }).loginAs(bia)

    anaCard.assertStatus(201)
    biaCard.assertStatus(201)
    assert.notEqual(data(anaCard).id, data(biaCard).id)

    // Responder o card da Bia não mexe no da Ana
    await client
      .post(`/cards/${data(biaCard).id}/answer`)
      .json({ answer: 'limpo' })
      .loginAs(bia)
    const untouched = await Card.findOrFail(data(anaCard).id)
    assert.equal(untouched.reps, 0)
  })
})
