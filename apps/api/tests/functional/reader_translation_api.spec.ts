import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import type { LanguageCode, SentenceTranslationView, WordTranslationView } from '@prosa/shared'
import aiConfig from '#config/ai'
import AiCall from '#models/ai_call'
import Card from '#models/card'
import ReaderTranslation from '#models/reader_translation'
import type User from '#models/user'
import Ai from '#services/ai/ai'
import Clock, { FixedClock } from '#services/clock'
import FakeAiProvider from '#tests/fakes/fake_ai_provider'
import { createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

const BODY = 'The team was reluctant at first. Then they agreed.\nA new paragraph starts here.'

async function paste(client: ApiClient, user: User, body = BODY, language: LanguageCode = 'en') {
  const response = await client
    .post('/sources')
    .json({ language, title: 'Notas', kind: 'texto', body })
    .loginAs(user)
  response.assertStatus(201)
  return data(response).textId as number
}

/** Pede a tradução da frase da primeira ocorrência de `term`. */
function translate(client: ApiClient, user: User, textId: number, term: string, body = BODY) {
  const at = body.indexOf(term)
  return client
    .post(`/texts/${textId}/translation`)
    .json({ charStart: at, charEnd: at + term.length })
    .loginAs(user)
}

async function translated(
  client: ApiClient,
  user: User,
  textId: number,
  term: string,
  body = BODY
) {
  const response = await translate(client, user, textId, term, body)
  response.assertStatus(200)
  return data(response) as SentenceTranslationView
}

/** Pede a tradução da palavra (ou do trecho) na `nth` ocorrência de `term` (a partir de 0). */
function translateWord(
  client: ApiClient,
  user: User,
  textId: number,
  term: string,
  { body = BODY, nth = 0 } = {}
) {
  let at = body.indexOf(term)
  for (let i = 0; i < nth; i++) at = body.indexOf(term, at + 1)
  return client
    .post(`/texts/${textId}/word-translation`)
    .json({ charStart: at, charEnd: at + term.length })
    .loginAs(user)
}

async function wordTranslated(
  client: ApiClient,
  user: User,
  textId: number,
  term: string,
  options: { body?: string; nth?: number } = {}
) {
  const response = await translateWord(client, user, textId, term, options)
  response.assertStatus(200)
  return data(response) as WordTranslationView
}

async function saveKey(client: ApiClient, user: User, provider: string, apiKey: string) {
  const response = await client.put(`/ai/keys/${provider}`).json({ apiKey }).loginAs(user)
  response.assertStatus(200)
}

function useAi(...providers: FakeAiProvider[]) {
  const list = providers.length > 0 ? providers : [new FakeAiProvider()]
  app.container.swap(Ai, () => Ai.with(...list))
  return list[0]
}

test.group('Leitor: traduzir a frase', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restoreAll()
  })

  test('traduz a frase da palavra, com o parágrafo de contexto, e registra o gasto', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const view = await translated(client, ana, textId, 'reluctant')

    assert.deepEqual(view, {
      sentence: { text: 'The team was reluctant at first.', start: 0, end: 32 },
      translation: 'tradução de: The team was reluctant at first.',
      cached: false,
    })
    assert.lengthOf(ai.translationCalls, 1)
    const [{ item, system, apiKey }] = ai.translationCalls
    assert.equal(item.sentence, 'The team was reluctant at first.')
    // o contexto é o parágrafo da frase, não o texto inteiro
    assert.equal(item.context, 'The team was reluctant at first. Then they agreed.')
    assert.include(system, 'Brazilian Portuguese')
    assert.equal(apiKey, 'chave-do-app')

    const calls = await AiCall.all()
    assert.lengthOf(calls, 1)
    const [call] = calls
    assert.deepEqual(
      [call.userId, call.language, call.textId, call.provider, call.purpose],
      [ana.id, 'en', textId, 'fake', 'traducao']
    )
    assert.deepEqual([call.keyOwner, call.status, call.items], ['app', 'ok', 1])
    assert.equal(Number(call.costUsd), 0.004)
  })

  test('a mesma frase não paga duas vezes, neste ou em outro texto', async ({ client, assert }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    await translated(client, ana, textId, 'reluctant')
    // outra palavra da mesma frase
    const again = await translated(client, ana, textId, 'team')
    assert.isTrue(again.cached)
    assert.equal(again.translation, 'tradução de: The team was reluctant at first.')

    // a mesma frase em outro texto
    const other = 'Notes.\nThe team was reluctant at first.'
    const otherId = await paste(client, ana, other)
    const elsewhere = await translated(client, ana, otherId, 'first', other)
    assert.isTrue(elsewhere.cached)
    assert.deepEqual(elsewhere.sentence, {
      text: 'The team was reluctant at first.',
      start: 7,
      end: 39,
    })

    assert.lengthOf(ai.translationCalls, 1)
    assert.lengthOf(await AiCall.all(), 1)
    assert.lengthOf(await ReaderTranslation.all(), 1)
  })

  test('um trecho que cruza frases traduz as duas', async ({ client, assert }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const view = await translated(client, ana, textId, 'first. Then')
    assert.equal(view.sentence.text, 'The team was reluctant at first. Then they agreed.')
  })

  test('só sob pedido: abrir o texto e marcar não traduz nada', async ({ client, assert }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)
    const at = BODY.indexOf('reluctant')
    await client
      .post(`/texts/${textId}/marks`)
      .json({ charStart: at, charEnd: at + 9 })
      .loginAs(ana)
    await client.get(`/texts/${textId}`).loginAs(ana)

    assert.lengthOf(ai.translationCalls, 0)
    assert.lengthOf(await ReaderTranslation.all(), 0)
  })

  test('não conta como ajuda nos cards das palavras da frase', async ({ client, assert }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)
    const at = BODY.indexOf('reluctant')
    const marked = await client
      .post(`/texts/${textId}/marks`)
      .json({ charStart: at, charEnd: at + 9 })
      .loginAs(ana)
    marked.assertStatus(201)

    await translated(client, ana, textId, 'reluctant')

    const card = await Card.findOrFail(data(marked).card.id)
    assert.equal(card.helpReveals, 0)
  })

  test('usa a IA escolhida e a chave do usuário primeiro; a do usuário não entra no limite', async ({
    client,
    assert,
  }) => {
    const claude = new FakeAiProvider().named('claude')
    const gpt = new FakeAiProvider().named('gpt')
    useAi(claude, gpt)
    const ana = await createUser('ana@prosa.test')
    const choice = await client.put('/ai/provider').json({ provider: 'gpt' }).loginAs(ana)
    choice.assertStatus(200)
    await saveKey(client, ana, 'gpt', 'sk-da-ana')
    const textId = await paste(client, ana)

    await translated(client, ana, textId, 'reluctant')

    assert.lengthOf(claude.translationCalls, 0)
    assert.deepEqual(
      gpt.translationCalls.map((call) => call.apiKey),
      ['sk-da-ana']
    )
    const [call] = await AiCall.all()
    assert.equal(call.provider, 'gpt')
    assert.equal(call.keyOwner, 'user')
  })

  test('chave sem crédito passa a vez para a próxima, sem gastar a tentativa', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    ai.fail = (apiKey) => (apiKey === 'sk-da-ana' ? 'sem_credito' : null)
    const ana = await createUser('ana@prosa.test')
    await saveKey(client, ana, 'fake', 'sk-da-ana')
    const textId = await paste(client, ana)

    const view = await translated(client, ana, textId, 'reluctant')

    assert.isFalse(view.cached)
    assert.deepEqual(
      ai.translationCalls.map((call) => call.apiKey),
      ['sk-da-ana', 'chave-do-app']
    )
    const calls = await AiCall.query().orderBy('id')
    assert.deepEqual(
      calls.map((call) => [call.keyOwner, call.status]),
      [
        ['user', 'erro'],
        ['app', 'ok'],
      ]
    )
  })

  test('resposta que não serve: tenta mais uma vez; falhou de novo, avisa e não guarda', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    ai.translation = () => ({ translation_pt: '   ' })
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const response = await translate(client, ana, textId, 'reluctant')

    response.assertStatus(503)
    response.assertBodyContains({ code: 'indisponivel' })
    assert.lengthOf(ai.translationCalls, 2)
    const calls = await AiCall.all()
    assert.deepEqual(
      calls.map((call) => call.status),
      ['invalida', 'invalida']
    )
    assert.lengthOf(await ReaderTranslation.all(), 0)

    // a segunda tentativa vale
    ai.translation = (item, attempt) => ({
      translation_pt: `tentativa ${attempt}: ${item.sentence}`,
    })
    const retry = await translated(client, ana, textId, 'reluctant')
    assert.equal(retry.translation, 'tentativa 3: The team was reluctant at first.')
  })

  test('sem IA: avisa o motivo e não chama ninguém', async ({ client, assert }) => {
    const ai = useAi()
    ai.appKey = null
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const response = await translate(client, ana, textId, 'reluctant')

    response.assertStatus(503)
    const body = response.body()
    assert.equal(body.code, 'nao_configurado')
    assert.include(body.message, 'Configurações')
    assert.lengthOf(ai.translationCalls, 0)
    assert.lengthOf(await AiCall.all(), 0)
  })

  test('no limite de gasto do dia, a chave do app não é usada (429)', async ({
    client,
    assert,
    cleanup,
  }) => {
    const ai = useAi()
    const before = aiConfig.userDailyUsd
    // cada chamada falsa custa US$ 0,004
    aiConfig.userDailyUsd = 0.004
    cleanup(() => {
      aiConfig.userDailyUsd = before
    })
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    await translated(client, ana, textId, 'reluctant')
    const blocked = await translate(client, ana, textId, 'agreed')

    blocked.assertStatus(429)
    blocked.assertBodyContains({ code: 'limite_usuario' })
    assert.lengthOf(ai.translationCalls, 1)
    // o que já foi traduzido continua vindo, sem gastar
    const cached = await translated(client, ana, textId, 'reluctant')
    assert.isTrue(cached.cached)
  })

  test('usuário B não traduz o texto de A nem reaproveita a tradução de A', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const anaText = await paste(client, ana)
    await translated(client, ana, anaText, 'reluctant')

    const foreign = await translate(client, bia, anaText, 'reluctant')
    foreign.assertStatus(404)

    // a mesma frase no texto de B: paga de novo, é dele
    const biaText = await paste(client, bia)
    const own = await translated(client, bia, biaText, 'reluctant')
    assert.isFalse(own.cached)
    assert.lengthOf(ai.translationCalls, 2)
    assert.lengthOf(await ReaderTranslation.query().where('user_id', bia.id), 1)
    assert.lengthOf(await ReaderTranslation.ownedBy(bia).where('user_id', ana.id), 0)
  })

  test('pede login e um trecho dentro do texto', async ({ client }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const anonymous = await client
      .post(`/texts/${textId}/translation`)
      .json({ charStart: 0, charEnd: 3 })
    anonymous.assertStatus(401)

    const outside = await client
      .post(`/texts/${textId}/translation`)
      .json({ charStart: 0, charEnd: BODY.length + 1 })
      .loginAs(ana)
    outside.assertStatus(422)

    const backwards = await client
      .post(`/texts/${textId}/translation`)
      .json({ charStart: 5, charEnd: 5 })
      .loginAs(ana)
    backwards.assertStatus(422)
  })
})

const LIKES = 'I like tea. It looks like rain.\nI like tea.'

test.group('Leitor: traduzir a palavra no sentido da frase', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restoreAll()
  })

  test('manda a frase inteira, com a palavra marcada, e volta só a palavra', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const view = await wordTranslated(client, ana, textId, 'reluctant')

    assert.deepEqual(view, {
      term: { text: 'reluctant', start: 13, end: 22 },
      sentence: { text: 'The team was reluctant at first.', start: 0, end: 32 },
      translation: 'pt(reluctant)',
      cached: false,
    })
    assert.lengthOf(ai.translationCalls, 1)
    const [{ item, system }] = ai.translationCalls
    assert.equal(item.term, 'reluctant')
    assert.equal(item.sentence, 'The team was ⟦reluctant⟧ at first.')
    assert.include(system, 'in the sense it has in this sentence')

    const [call] = await AiCall.all()
    assert.deepEqual(
      [call.purpose, call.textId, call.keyOwner, call.status],
      ['traducao_palavra', textId, 'app', 'ok']
    )
  })

  test('a mesma palavra em outra frase pede de novo; na mesma frase, não paga duas vezes', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, LIKES)

    // "like" gostar e "like" como: frases diferentes, pedidos diferentes
    const enjoy = await wordTranslated(client, ana, textId, 'like', { body: LIKES })
    const similar = await wordTranslated(client, ana, textId, 'like', { body: LIKES, nth: 1 })
    assert.equal(enjoy.sentence.text, 'I like tea.')
    assert.equal(similar.sentence.text, 'It looks like rain.')
    assert.deepEqual(
      ai.translationCalls.map((call) => call.item.sentence),
      ['I ⟦like⟧ tea.', 'It looks ⟦like⟧ rain.']
    )

    // a mesma frase de novo (outro parágrafo, ou outro texto): vem guardada
    const again = await wordTranslated(client, ana, textId, 'like', { body: LIKES, nth: 2 })
    assert.isTrue(again.cached)
    assert.equal(again.term.start, LIKES.lastIndexOf('like'))
    const otherBody = 'Notes.\nI like tea.'
    const otherId = await paste(client, ana, otherBody)
    const elsewhere = await wordTranslated(client, ana, otherId, 'like', { body: otherBody })
    assert.isTrue(elsewhere.cached)
    assert.lengthOf(ai.translationCalls, 2)

    // a tradução da frase é outra coisa: não sai do cache da palavra
    const sentence = await translated(client, ana, textId, 'like', LIKES)
    assert.isFalse(sentence.cached)
    assert.lengthOf(ai.translationCalls, 3)
    const rows = await ReaderTranslation.query().orderBy('id')
    assert.deepEqual(
      rows.map((row) => [row.scope, row.term]),
      [
        ['palavra', 'like'],
        ['palavra', 'like'],
        ['frase', null],
      ]
    )
  })

  test('um trecho de várias palavras é traduzido junto', async ({ client, assert }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const view = await wordTranslated(client, ana, textId, 'at first')
    assert.equal(view.translation, 'pt(at first)')
    assert.equal(ai.translationCalls[0].item.sentence, 'The team was reluctant ⟦at first⟧.')
  })

  test('a IA devolveu uma frase em vez da palavra: tenta de novo e, se insiste, avisa', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    ai.translation = () => ({ translation_pt: 'palavra '.repeat(30) })
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const response = await translateWord(client, ana, textId, 'reluctant')

    response.assertStatus(503)
    response.assertBodyContains({ code: 'indisponivel' })
    assert.lengthOf(ai.translationCalls, 2)
    assert.lengthOf(await ReaderTranslation.all(), 0)
  })

  test('não conta como ajuda no card da palavra', async ({ client, assert }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)
    const at = BODY.indexOf('reluctant')
    const marked = await client
      .post(`/texts/${textId}/marks`)
      .json({ charStart: at, charEnd: at + 9 })
      .loginAs(ana)
    marked.assertStatus(201)

    await wordTranslated(client, ana, textId, 'reluctant')

    const card = await Card.findOrFail(data(marked).card.id)
    assert.equal(card.helpReveals, 0)
  })

  test('usuário B não traduz palavra do texto de A; pede login e uma palavra', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const textId = await paste(client, ana)

    const foreign = await translateWord(client, bia, textId, 'reluctant')
    foreign.assertStatus(404)
    const anonymous = await client
      .post(`/texts/${textId}/word-translation`)
      .json({ charStart: 0, charEnd: 3 })
    anonymous.assertStatus(401)
    const blank = await translateWord(client, ana, textId, '. ')
    blank.assertStatus(422)
    assert.lengthOf(ai.translationCalls, 0)
  })
})

test.group('Leitor: traduzir a frase, sem trocar classes do container', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('com os provedores de verdade e sem chave: avisa, sem chamar ninguém, sem 500', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const response = await translate(client, ana, textId, 'reluctant')

    response.assertStatus(503)
    response.assertBodyContains({ code: 'nao_configurado' })
    assert.lengthOf(await AiCall.all(), 0)
  })
})
