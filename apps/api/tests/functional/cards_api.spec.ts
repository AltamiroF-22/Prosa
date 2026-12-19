import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import Lexeme from '#models/lexeme'
import LexemeReading from '#models/lexeme_reading'
import Note from '#models/note'
import ReviewCard from '#models/review_card'
import Sense from '#models/sense'
import Ai from '#services/ai/ai'
import Clock, { FixedClock } from '#services/clock'
import FakeAiProvider from '#tests/fakes/fake_ai_provider'
import { createLexemes, createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

/** Corpo da resposta. Os tipos gerados não enxergam as relações carregadas. */
const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

async function senseOf(lexeme: Lexeme, glossPt = 'gostar') {
  return Sense.create({
    lexemeId: lexeme.id,
    language: lexeme.language,
    reading: null,
    partOfSpeech: 'verb',
    glossEn: 'to enjoy',
    glossPt,
    source: 'oewn',
    sourceRef: null,
    position: 0,
    ownerUserId: null,
  })
}

test.group('API de cards do sentido', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restoreAll()
  })

  test('tudo exige login', async ({ client }) => {
    const create = await client.post('/cards').json({ lexemeId: 1 })
    create.assertStatus(401)
  })

  test('POST /cards cria o card do sentido, com o lexema, sem FSRS', async ({ client, assert }) => {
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
    assert.equal(card.example, '我吃了。')
    assert.deepEqual(card.lexeme.readings, [{ reading: 'le', isPrimary: true }])
    // o FSRS é dos cards das frases; sem sentido, a frase não vira nota
    assert.notProperty(card, 'due')
    assert.notProperty(card, 'step')
    assert.lengthOf(await Note.all(), 0)
  })

  test('com o sentido e uma frase, a frase vira nota: o card de criar nasce na hora', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const [lexeme] = await createLexemes('en', 1)
    const sense = await senseOf(lexeme)

    const response = await client
      .post('/cards')
      .json({ lexemeId: lexeme.id, senseId: sense.id, example: 'We like it.' })
      .loginAs(ana)

    response.assertStatus(201)
    const note = await Note.query().where('card_id', data(response).id).firstOrFail()
    assert.include(note.serialize(), {
      sentence: 'We like it.',
      term: lexeme.term,
      status: 'gerando',
    })
    const cards = await ReviewCard.query().where('note_id', note.id).orderBy('position')
    assert.deepEqual(
      cards.map((card) => [card.kind, card.instruction, card.prompt, card.reference]),
      [
        ['apresentar', 'Leia, ouça e copie a frase', 'We like it.', 'We like it.'],
        [
          'criar',
          'Escreva uma frase sua com a palavra, neste sentido',
          `${lexeme.term} — gostar`,
          null,
        ],
      ]
    )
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
  })
})
