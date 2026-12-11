import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import Sense from '#models/sense'
import type User from '#models/user'
import Ai from '#services/ai/ai'
import CardGenerationService from '#services/ai/card_generation_service'
import SenseAnalysisService from '#services/ai/sense_analysis_service'
import Clock, { FixedClock } from '#services/clock'
import FakeAiProvider, { type FakeMark } from '#tests/fakes/fake_ai_provider'
import { createUser } from '#tests/helpers'
import { answerSenseCard, queueSenseCardIds } from '#tests/review_helpers'

/**
 * "Já sei (neste sentido)" (VUL-14): o saber é do sentido, nunca da
 * palavra solta.
 */

const NOON = new Date('2026-03-10T15:00:00Z')

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

/** "like" no dicionário, com dois sentidos: gostar e parecido. */
async function like() {
  const lexeme = await Lexeme.create({
    language: 'en',
    term: 'like',
    sense: '',
    kind: 'word',
    level: null,
    frequencyRank: null,
    ownerUserId: null,
  })
  const senses: Sense[] = []
  for (const [position, gloss] of ['find enjoyable', 'similar to'].entries()) {
    senses.push(
      await Sense.create({
        lexemeId: lexeme.id,
        language: 'en',
        reading: null,
        partOfSpeech: null,
        glossEn: gloss,
        glossPt: null,
        source: 'oewn',
        sourceRef: `like-${position}`,
        position,
        ownerUserId: null,
      })
    )
  }
  return { lexeme, enjoy: senses[0], similar: senses[1] }
}

async function paste(client: ApiClient, user: User, body: string) {
  const response = await client
    .post('/sources')
    .json({ language: 'en', title: 'Texto', kind: 'texto', body })
    .loginAs(user)
  response.assertStatus(201)
  return data(response).textId as number
}

/** Marca a n-ésima ocorrência de `term`: para estudar ou, com `known`, como "já sei". */
async function mark(
  client: ApiClient,
  user: User,
  textId: number,
  body: string,
  term: string,
  { nth = 0, known = false } = {}
) {
  let at = -1
  for (let i = 0; i <= nth; i++) at = body.indexOf(term, at + 1)
  const response = await client
    .post(`/texts/${textId}/marks`)
    .json({ charStart: at, charEnd: at + term.length, known })
    .loginAs(user)
  response.assertStatus(201)
  return data(response)
}

async function analyze(user: User, textId: number) {
  const service = await app.container.make(SenseAnalysisService)
  await service.analyzeText(user, textId)
  // a nota nasce esperando a IA; sem os cards escritos, ela não entra na fila
  const cards = await app.container.make(CardGenerationService)
  await cards.generatePending(user)
}

/** A IA escolhe pelo contexto: "tea" e "music" são gostar; o resto, parecido. */
function contextAi(enjoy: Sense, similar: Sense) {
  const ai = new FakeAiProvider((m: FakeMark) => ({
    sense_id: /tea|music/.test(m.sentence) ? enjoy.id : similar.id,
  }))
  app.container.swap(Ai, () => Ai.with(ai))
  return ai
}

async function queueIds(client: ApiClient, user: User) {
  return queueSenseCardIds(client, user)
}

/** O token de `term` (n-ésimo) no texto aberto no leitor. */
function tokenOf(view: any, term: string, nth = 0) {
  return view.tokens.filter((token: any) => token.text === term)[nth]
}

test.group('Já sei (neste sentido)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => {
      app.container.restore(Clock)
      app.container.restore(Ai)
    }
  })

  test('fica guardado por sentido: "like" gostar sabido não faz "like" parecido sabido', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { enjoy, similar } = await like()
    contextAi(enjoy, similar)

    const first = 'I like tea.'
    const text1 = await paste(client, ana, first)
    const known = await mark(client, ana, text1, first, 'like', { known: true })
    assert.isTrue(known.occurrence.known)
    assert.equal(known.occurrence.status, 'analisando')
    await analyze(ana, text1)

    const card = await Card.ownedBy(ana).where('sense_id', enjoy.id).firstOrFail()
    assert.isNotNull(card.knownAt)
    // sabido sai da fila
    assert.notInclude(await queueIds(client, ana), card.id)

    const panel = data(await client.get(`/occurrences/${known.occurrence.id}`).loginAs(ana))
    assert.equal(panel.sense.gloss, 'find enjoyable')
    assert.isTrue(panel.card.known)
    assert.equal(panel.card.state, 'sabida')

    // num texto novo, "like" sem marca não diz o sentido: não aparece como sabida
    const second = 'It looks like rain. We like music.'
    const text2 = await paste(client, ana, second)
    let view = data(await client.get(`/texts/${text2}`).loginAs(ana))
    assert.equal(tokenOf(view, 'like', 0).state, 'estudada')
    assert.equal(tokenOf(view, 'like', 1).state, 'estudada')
    assert.equal(view.text.coverage, 0)

    // "like" parecido, marcado para estudar: outro card, em estudo
    const rain = await mark(client, ana, text2, second, 'like', { nth: 0 })
    // "like" gostar, "já sei" de novo: o mesmo card sabido
    const music = await mark(client, ana, text2, second, 'like', { nth: 1, known: true })
    await analyze(ana, text2)

    const rainCard = await Card.ownedBy(ana).where('sense_id', similar.id).firstOrFail()
    assert.isNull(rainCard.knownAt)
    assert.include(await queueIds(client, ana), rainCard.id)
    const musicPanel = data(await client.get(`/occurrences/${music.occurrence.id}`).loginAs(ana))
    assert.equal(musicPanel.card.id, card.id)

    view = data(await client.get(`/texts/${text2}`).loginAs(ana))
    assert.equal(tokenOf(view, 'like', 0).state, 'user')
    assert.equal(tokenOf(view, 'like', 1).state, 'sabida')
    assert.deepEqual(
      view.marks.map((m: any) => [m.id, m.state]),
      [
        [rain.occurrence.id, 'user'],
        [music.occurrence.id, 'sabida'],
      ]
    )
    // a cobertura conta só o "like" sabido no sentido certo: 1 de 7 palavras
    assert.equal(view.text.coverage, 14)
  })

  test('sem IA: espera fora da fila, e a escolha à mão deixa o sentido sabido', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { enjoy, similar } = await like()
    contextAi(enjoy, similar).appKey = null

    const body = 'I like tea.'
    const textId = await paste(client, ana, body)
    const known = await mark(client, ana, textId, body, 'like', { known: true })
    assert.equal(known.occurrence.status, 'sem_analise')
    assert.isNull(known.sense)
    // o card "a definir" de um "já sei" não entra na fila enquanto espera o sentido
    assert.isTrue(known.card.known)
    assert.notInclude(await queueIds(client, ana), known.card.id)

    const chosen = await client
      .put(`/occurrences/${known.occurrence.id}/sense`)
      .json({ senseId: enjoy.id })
      .loginAs(ana)
    chosen.assertStatus(200)
    assert.equal(data(chosen).sense.gloss, 'find enjoyable')
    assert.isTrue(data(chosen).card.known)

    // trocar para outro sentido leva o "já sei" junto
    const changed = await client
      .put(`/occurrences/${known.occurrence.id}/sense`)
      .json({ senseId: similar.id })
      .loginAs(ana)
    assert.isTrue(data(changed).card.known)
    assert.equal(data(changed).sense.gloss, 'similar to')
    const cards = await Card.ownedBy(ana).orderBy('id')
    assert.deepEqual(
      cards.map((card) => [card.senseId, card.known]),
      [[similar.id, true]]
    )
  })

  test('marcar para estudar a mesma palavra tira o "a definir" do "já sei"; só o sentido estudado vai à fila', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { enjoy, similar } = await like()
    contextAi(enjoy, similar).appKey = null

    const body = 'I like tea. It looks like rain.'
    const textId = await paste(client, ana, body)
    const known = await mark(client, ana, textId, body, 'like', { known: true })
    const study = await mark(client, ana, textId, body, 'like', { nth: 1 })
    assert.equal(study.card.id, known.card.id)
    assert.isFalse(study.card.known)
    // sem sentido ainda não há frase para revisar
    assert.notInclude(await queueIds(client, ana), known.card.id)

    // cada uma no seu sentido: gostar sabido, parecido em estudo
    await client
      .put(`/occurrences/${known.occurrence.id}/sense`)
      .json({ senseId: enjoy.id })
      .loginAs(ana)
    await client
      .put(`/occurrences/${study.occurrence.id}/sense`)
      .json({ senseId: similar.id })
      .loginAs(ana)
    const cards = await Card.ownedBy(ana).orderBy('id')
    assert.sameDeepMembers(
      cards.map((card) => [card.senseId, card.known]),
      [
        [enjoy.id, true],
        [similar.id, false],
      ]
    )
    const queued = await queueIds(client, ana)
    assert.include(queued, cards.find((card) => card.senseId === similar.id)!.id)
    assert.notInclude(queued, cards.find((card) => card.senseId === enjoy.id)!.id)
  })

  test('card em estudo do mesmo sentido: "já sei" o tira da fila com o histórico; "voltar a estudar" devolve', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { enjoy, similar } = await like()
    contextAi(enjoy, similar)

    const body = 'I like tea.'
    const textId = await paste(client, ana, body)
    const marked = await mark(client, ana, textId, body, 'like')
    await analyze(ana, textId)
    const enjoyCard = await Card.ownedBy(ana).where('sense_id', enjoy.id).firstOrFail()
    const cardId = enjoyCard.id
    const reviewed = await answerSenseCard(client, ana, cardId)

    // pelo menu (mesmo lugar) ou pelo painel: a marca passa a dizer "já sei"
    const again = await client
      .post(`/texts/${textId}/marks`)
      .json({ charStart: 2, charEnd: 6, known: true })
      .loginAs(ana)
    again.assertStatus(200)
    assert.isTrue(data(again).occurrence.known)
    assert.isTrue(data(again).card.known)
    let card = await Card.findOrFail(cardId)
    assert.isNotNull(card.knownAt)
    // o histórico fica nos cards da frase
    await reviewed.refresh()
    assert.equal(reviewed.reps, 1)
    assert.isNull(card.archivedAt)

    // a fila não traz o card sabido, nem quando ele vence
    app.container.swap(Clock, () => new FixedClock(new Date('2026-06-10T15:00:00Z')))
    assert.notInclude(await queueIds(client, ana), cardId)

    // voltar a estudar pelo painel
    const studying = await client
      .put(`/occurrences/${marked.occurrence.id}/known`)
      .json({ known: false })
      .loginAs(ana)
    studying.assertStatus(200)
    assert.isFalse(data(studying).occurrence.known)
    assert.isFalse(data(studying).card.known)
    assert.include(await queueIds(client, ana), cardId)

    // "já sei" pelo painel e "voltar a estudar" pelo baralho
    await client
      .put(`/occurrences/${marked.occurrence.id}/known`)
      .json({ known: true })
      .loginAs(ana)
    let decks = data(await client.get('/decks').qs({ language: 'en' }).loginAs(ana))
    assert.isTrue(decks[0].cards[0].card.known)
    assert.equal(decks[0].cards[0].card.state, 'sabida')

    const forgotten = await client.delete(`/cards/${cardId}/known`).loginAs(ana)
    forgotten.assertStatus(200)
    card = await Card.findOrFail(cardId)
    assert.isNull(card.knownAt)
    // o histórico fica nos cards da frase
    await reviewed.refresh()
    assert.equal(reviewed.reps, 1)
    decks = data(await client.get('/decks').qs({ language: 'en' }).loginAs(ana))
    assert.isFalse(decks[0].cards[0].card.known)
    const panel = data(await client.get(`/occurrences/${marked.occurrence.id}`).loginAs(ana))
    assert.isFalse(panel.occurrence.known)
    void similar
  })

  test('desfazer o "já sei" logo depois apaga a marca e o card novo', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { enjoy, similar } = await like()
    contextAi(enjoy, similar)

    const body = 'I like tea.'
    const textId = await paste(client, ana, body)
    const known = await mark(client, ana, textId, body, 'like', { known: true })
    const undone = await client.delete(`/occurrences/${known.occurrence.id}`).loginAs(ana)
    assert.equal(data(undone).card, 'deleted')
    assert.lengthOf(await Card.all(), 0)
  })

  test('vale para trechos (phrasal verbs)', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const ai = new FakeAiProvider(() => ({
      sense_id: null,
      new_sense: { gloss_en: 'to discover', gloss_pt: 'descobrir' },
    }))
    app.container.swap(Ai, () => Ai.with(ai))

    const body = 'She found out the truth.'
    const textId = await paste(client, ana, body)
    const known = await mark(client, ana, textId, body, 'found out', { known: true })
    assert.equal(known.lexeme.kind, 'phrase')
    await analyze(ana, textId)

    const view = data(await client.get(`/texts/${textId}`).loginAs(ana))
    assert.equal(view.marks[0].state, 'sabida')
    // as duas palavras do trecho sabido contam: 2 de 5
    assert.equal(view.text.coverage, 40)
  })

  test('isolamento: B não vê nem altera o "já sei" de A', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const { enjoy, similar } = await like()
    contextAi(enjoy, similar)

    const body = 'I like tea.'
    const anaText = await paste(client, ana, body)
    const known = await mark(client, ana, anaText, body, 'like', { known: true })
    await analyze(ana, anaText)

    // B não acha a marca nem o card de A
    const put = await client
      .put(`/occurrences/${known.occurrence.id}/known`)
      .json({ known: false })
      .loginAs(bia)
    put.assertStatus(404)
    const forget = await client.delete(`/cards/${known.card.id}/known`).loginAs(bia)
    forget.assertStatus(404)
    const anaCard = await Card.findOrFail(known.card.id)
    assert.isNotNull(anaCard.knownAt)

    // o mesmo sentido no texto de B não aparece sabido para B
    const biaText = await paste(client, bia, body)
    const view = data(await client.get(`/texts/${biaText}`).loginAs(bia))
    assert.isNull(tokenOf(view, 'like').state)
    assert.equal(view.text.coverage, 0)
    // B marca "like" para estudar: o card dele é dele, e em estudo
    const biaMark = await mark(client, bia, biaText, body, 'like')
    await analyze(bia, biaText)
    const biaPanel = data(await client.get(`/occurrences/${biaMark.occurrence.id}`).loginAs(bia))
    assert.isFalse(biaPanel.card.known)
    assert.notEqual(biaPanel.card.id, known.card.id)
  })

  test('tudo exige login', async ({ client }) => {
    const put = await client.put('/occurrences/1/known').json({ known: true })
    put.assertStatus(401)
    const forget = await client.delete('/cards/1/known')
    forget.assertStatus(401)
  })
})
