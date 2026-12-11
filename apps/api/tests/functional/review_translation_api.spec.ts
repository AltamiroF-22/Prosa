import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import type { ReviewItem, ReviewTranslationView } from '@prosa/shared'
import Card from '#models/card'
import ReviewCard from '#models/review_card'
import type User from '#models/user'
import Ai from '#services/ai/ai'
import CardGenerationService from '#services/ai/card_generation_service'
import SenseAnalysisService from '#services/ai/sense_analysis_service'
import Clock, { FixedClock } from '#services/clock'
import FakeAiProvider from '#tests/fakes/fake_ai_provider'
import { createUser } from '#tests/helpers'

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

const NOON = new Date('2026-03-10T15:00:00Z')
const BODY = 'Reluctant at first, the team agreed. Then they were reluctant again.'
const FIRST = 'Reluctant at first, the team agreed.'

/** Cola o texto, marca "Reluctant", roda a análise e os cards e devolve a fila. */
async function reviewQueue(client: ApiClient, user: User) {
  const pasted = await client
    .post('/sources')
    .json({ language: 'en', title: 'Notas', kind: 'texto', body: BODY })
    .loginAs(user)
  pasted.assertStatus(201)
  const textId = data(pasted).textId as number
  const marked = await client
    .post(`/texts/${textId}/marks`)
    .json({ charStart: 0, charEnd: 'Reluctant'.length })
    .loginAs(user)
  marked.assertStatus(201)

  const senses = await app.container.make(SenseAnalysisService)
  await senses.analyzeText(user, textId)
  const cards = await app.container.make(CardGenerationService)
  await cards.generatePending(user)

  const response = await client.get('/review').qs({ language: 'en' }).loginAs(user)
  response.assertStatus(200)
  return data(response).items as ReviewItem[]
}

const cardOf = (items: ReviewItem[], kind: 'traduzir') =>
  items.find((item) => item.card.kind === kind)!

/** O criar fica preso até o resto da frase firmar: vem do banco, não da fila. */
async function createCard() {
  const card = await ReviewCard.query().where('kind', 'criar').preload('note').firstOrFail()
  return { card: { id: card.id }, senseCardId: card.note.cardId }
}

function translate(client: ApiClient, user: User, cardId: number) {
  return client.post(`/review/cards/${cardId}/translation`).loginAs(user)
}

test.group('Revisão: pedir tradução', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restoreAll()
  })

  test('traz a palavra no sentido da frase e a frase da nota, e conta como ajuda', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const items = await reviewQueue(client, ana)
    const criar = await createCard()
    const traduzir = cardOf(items, 'traduzir')
    ai.translationCalls.length = 0

    const response = await translate(client, ana, criar.card.id)

    response.assertStatus(200)
    assert.deepEqual(data(response), {
      term: { text: 'Reluctant', translation: 'pt(Reluctant)' },
      // a frase em português da nota (o enunciado do traduzir), sem chamar a IA
      sentence: traduzir.exercise.prompt,
      helpReveals: 1,
    } satisfies ReviewTranslationView)
    assert.lengthOf(ai.translationCalls, 1)
    // a IA recebe a frase de origem com a palavra marcada
    assert.equal(ai.translationCalls[0].item.sentence, FIRST.replace('Reluctant', '⟦Reluctant⟧'))
    const senseCard = await Card.findOrFail(criar.senseCardId)
    assert.equal(senseCard.helpReveals, 1)

    // pedir de novo não paga de novo: vem do cache do leitor
    await translate(client, ana, criar.card.id)
    assert.lengthOf(ai.translationCalls, 1)
  })

  test('no traduzir a frase não vem: ela já é o enunciado', async ({ client, assert }) => {
    app.container.swap(Ai, () => Ai.with(new FakeAiProvider()))
    const ana = await createUser('ana@prosa.test')
    const traduzir = cardOf(await reviewQueue(client, ana), 'traduzir')

    const response = await translate(client, ana, traduzir.card.id)

    response.assertStatus(200)
    assert.deepInclude(data(response), {
      term: { text: 'Reluctant', translation: 'pt(Reluctant)' },
      sentence: null,
    })
  })

  test('sem a palavra pela IA, a frase ainda vem', async ({ client, assert }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    await reviewQueue(client, ana)
    const criar = await createCard()
    ai.translation = () => ({ translation_pt: '' })

    const response = await translate(client, ana, criar.card.id)

    response.assertStatus(200)
    assert.isNull(data(response).term.translation)
    assert.isString(data(response).sentence)
  })

  test('usuário B não enxerga nem pede a tradução do card do usuário A', async ({
    client,
    assert,
  }) => {
    app.container.swap(Ai, () => Ai.with(new FakeAiProvider()))
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    await reviewQueue(client, ana)
    const criar = await createCard()

    const response = await translate(client, bia, criar.card.id)

    response.assertStatus(404)
    const senseCard = await Card.findOrFail(criar.senseCardId)
    assert.equal(senseCard.helpReveals, 0)
  })
})
