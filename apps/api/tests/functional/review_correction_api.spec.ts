import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import type { ReviewCorrectionView, ReviewItem } from '@prosa/shared'
import AiCall from '#models/ai_call'
import Attempt from '#models/attempt'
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

async function correct(client: ApiClient, user: User, cardId: number, typed: string) {
  return client.post(`/review/cards/${cardId}/correction`).json({ typed }).loginAs(user)
}

test.group('Revisão: a correção do que se escreveu', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restoreAll()
  })

  test('igual à referência (sem espaços nas pontas e sem maiúsculas) não chama a IA', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const traduzir = cardOf(await reviewQueue(client, ana), 'traduzir')
    assert.equal(traduzir.exercise.reference, FIRST)

    const response = await correct(client, ana, traduzir.card.id, `  ${FIRST.toUpperCase()}  `)

    response.assertStatus(200)
    assert.deepInclude(data(response), {
      exact: true,
      correct: true,
      mistakes: [],
      tip: '',
      suggested: 'limpo',
    })
    assert.lengthOf(ai.correctionCalls, 0)
  })

  test('qualquer outra diferença vai para a IA, com o card, a palavra e o sentido', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    ai.correction = () => ({
      correct: false,
      corrected: 'Reluctant at first, the team agreed.',
      mistakes: [
        { wrong: 'first the', right: 'first, the', why_pt: 'vírgula depois da oração inicial' },
        // trecho que não está na resposta: fica de fora
        { wrong: 'agred', right: 'agreed', why_pt: 'grafia' },
        { wrong: '', right: '.', why_pt: 'faltou o ponto final' },
      ],
      tip_pt: '',
      suggested_answer: 'travei',
    })
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const traduzir = cardOf(await reviewQueue(client, ana), 'traduzir')

    // só a pontuação muda: ainda assim a IA corrige
    const typed = 'Reluctant at first the team agreed'
    const response = await correct(client, ana, traduzir.card.id, typed)

    response.assertStatus(200)
    assert.deepEqual(data(response), {
      exact: false,
      correct: false,
      corrected: 'Reluctant at first, the team agreed.',
      mistakes: [
        { wrong: 'first the', right: 'first, the', why: 'vírgula depois da oração inicial' },
        { wrong: '', right: '.', why: 'faltou o ponto final' },
      ],
      tip: '',
      suggested: 'travei',
    } satisfies ReviewCorrectionView)
    assert.lengthOf(ai.correctionCalls, 1)
    assert.deepEqual(ai.correctionCalls[0].item, {
      kind: 'traduzir',
      instruction: traduzir.exercise.instruction,
      prompt: traduzir.exercise.prompt,
      reference: FIRST,
      term: 'Reluctant',
      sense: 'sense of Reluctant / sentido novo',
      answer: typed,
    })
    // fica no gasto da IA; não grava tentativa
    const call = await AiCall.query().where('purpose', 'correcao').firstOrFail()
    assert.include(call.serialize(), { userId: ana.id, keyOwner: 'app', status: 'ok' })
    assert.lengthOf(await Attempt.all(), 0)
  })

  test('o criar, sem referência, sempre vai para a IA', async ({ client, assert }) => {
    const ai = new FakeAiProvider()
    ai.correction = (item) => ({
      correct: true,
      corrected: item.answer,
      mistakes: [],
      tip_pt: '',
      suggested_answer: 'limpo',
    })
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    await reviewQueue(client, ana)
    const criar = await createCard()

    const response = await correct(client, ana, criar.card.id, 'I was reluctant to go.')

    response.assertStatus(200)
    assert.deepEqual(data(response), {
      exact: false,
      correct: true,
      corrected: 'I was reluctant to go.',
      mistakes: [],
      tip: '',
      suggested: 'limpo',
    })
    assert.equal(ai.correctionCalls[0].item.reference, null)
  })

  test('errada sem explicação não serve: tenta mais uma vez e depois avisa', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    ai.correction = (item) => ({
      correct: false,
      corrected: item.answer,
      mistakes: [],
      tip_pt: '',
      suggested_answer: 'nao_lembrei',
    })
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const traduzir = cardOf(await reviewQueue(client, ana), 'traduzir')

    const response = await correct(client, ana, traduzir.card.id, 'the team agreed')

    response.assertStatus(503)
    response.assertBodyContains({ code: 'indisponivel' })
    assert.lengthOf(ai.correctionCalls, 2)
  })

  test('sem IA, avisa o motivo e nada trava', async ({ client }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const traduzir = cardOf(await reviewQueue(client, ana), 'traduzir')
    ai.appKey = null

    const response = await correct(client, ana, traduzir.card.id, 'the team agreed')

    response.assertStatus(503)
    response.assertBodyContains({ code: 'nao_configurado' })
  })

  test('resposta vazia não é aceita', async ({ client }) => {
    app.container.swap(Ai, () => Ai.with(new FakeAiProvider()))
    const ana = await createUser('ana@prosa.test')
    const traduzir = cardOf(await reviewQueue(client, ana), 'traduzir')

    const response = await correct(client, ana, traduzir.card.id, '   ')

    response.assertStatus(422)
  })

  test('usuário B não enxerga nem corrige o card do usuário A', async ({ client, assert }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const traduzir = cardOf(await reviewQueue(client, ana), 'traduzir')

    const response = await correct(client, bia, traduzir.card.id, 'the team agreed')

    response.assertStatus(404)
    assert.lengthOf(ai.correctionCalls, 0)
  })
})
