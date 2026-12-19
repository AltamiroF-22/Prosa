import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { LanguageCode, TextTopic } from '@prosa/shared'
import AiCall from '#models/ai_call'
import Deck from '#models/deck'
import Lexeme from '#models/lexeme'
import Source from '#models/source'
import Text from '#models/text'
import Ai from '#services/ai/ai'
import Clock, { FixedClock } from '#services/clock'
import { createUser } from '#tests/helpers'
import FakeAiProvider from '#tests/fakes/fake_ai_provider'

const NOON = new Date('2026-03-10T15:00:00Z')

type User = Awaited<ReturnType<typeof createUser>>

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

async function word(language: LanguageCode, term: string, level: string | null) {
  return Lexeme.create({
    language,
    term,
    sense: '',
    kind: 'word',
    level,
    frequencyRank: null,
    ownerUserId: null,
  })
}

async function setLevel(client: ApiClient, user: User, language: LanguageCode, level: string) {
  const response = await client
    .patch(`/language-settings/${language}`)
    .json({ level })
    .loginAs(user)
  response.assertStatus(200)
}

function write(
  client: ApiClient,
  user: User,
  language: LanguageCode = 'en',
  topic: TextTopic = 'comida'
) {
  return client.post('/sources/write').json({ language, topic, length: 'curto' }).loginAs(user)
}

/** 25 palavras, todas A1 para o iniciante ("likes" acha o nível de "like"). */
const EASY = Array.from({ length: 5 }, () => 'The cat likes the dog.').join(' ')
/** O mesmo, com "milk" (A2) em 5 das 25 palavras: 20% novas. */
const HARD = Array.from({ length: 5 }, () => 'The cat likes the milk.').join(' ')

test.group('Texto no meu nível, escrito pela IA (VUL-50)', (group) => {
  let ai: FakeAiProvider

  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    return () => {
      app.container.restore(Clock)
      app.container.restore(Ai)
    }
  })
  group.each.setup(async () => {
    for (const term of ['the', 'cat', 'like', 'dog']) await word('en', term, 'A1')
    await word('en', 'milk', 'A2')
  })

  test('um iniciante sem nenhum texto pede um e lê na hora', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    await setLevel(client, ana, 'en', 'iniciante')
    ai.write = () => ({ title: 'My cat', text: EASY })

    const response = await write(client, ana)

    response.assertStatus(201)
    const source = data(response)
    assert.include(source, { title: 'My cat', kind: 'texto', origin: 'ia', wordCount: 25 })
    assert.equal(source.difficulty.newPercent, 0)

    // uma fonte comum: o texto e o baralho dele
    const text = await Text.findOrFail(source.textId)
    assert.equal(text.body, EASY)
    await Deck.findByOrFail('text_id', text.id)
    const shelf = await client.get('/sources').qs({ language: 'en' }).loginAs(ana)
    assert.equal(data(shelf)[0].origin, 'ia')

    // o pedido leva o nível e o vocabulário dele (A1, sem o A2)
    const [{ item }] = ai.writeCalls
    assert.include(item, { learner_level: 'beginner', dictionary_level: 'A1', topic: 'Comida' })
    assert.includeMembers(item.allowed_vocabulary!, ['the', 'cat', 'like', 'dog'])
    assert.notInclude(item.allowed_vocabulary!, 'milk')
    assert.equal(item.approximate_words, 40)

    const call = await AiCall.query().where('purpose', 'texto').firstOrFail()
    assert.include(call.serialize(), { userId: ana.id, keyOwner: 'app', status: 'ok' })
  })

  test('fora do nível: pede de novo uma vez, com as palavras a trocar', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await setLevel(client, ana, 'en', 'iniciante')
    ai.write = (_item, attempt) => ({ title: 'Milk', text: attempt === 1 ? HARD : EASY })

    const response = await write(client, ana)

    response.assertStatus(201)
    assert.lengthOf(ai.writeCalls, 2)
    assert.deepEqual(ai.writeCalls[0].item.replace_words, [])
    assert.deepEqual(ai.writeCalls[1].item.replace_words, ['milk'])
    const calls = await AiCall.query().where('purpose', 'texto').orderBy('id')
    assert.deepEqual(
      calls.map((call) => call.status),
      ['invalida', 'ok']
    )
  })

  test('fora do nível duas vezes: não salva nada e avisa', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    await setLevel(client, ana, 'en', 'iniciante')
    ai.write = () => ({ title: 'Milk', text: HARD })

    const response = await write(client, ana)

    response.assertStatus(503)
    response.assertBodyContains({ code: 'indisponivel' })
    assert.lengthOf(ai.writeCalls, 2)
    assert.lengthOf(await Source.all(), 0)
  })

  test('o tamanho também é conferido, e o nível declarado muda o limite', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    ai.write = (_item, attempt) => ({ title: 'Cat', text: attempt === 1 ? 'The cat.' : HARD })

    // sem nível respondido vale o intermediário (até B1): o "milk" já é conhecido
    const response = await write(client, ana)

    response.assertStatus(201)
    assert.lengthOf(ai.writeCalls, 2)
    assert.equal(ai.writeCalls[0].item.dictionary_level, 'B1')
  })

  test('no mandarim, o iniciante recebe só o HSK 1', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    await setLevel(client, ana, 'zh', 'iniciante')
    await word('zh', '我', 'HSK1')
    await word('zh', '喜欢', 'HSK1')
    await word('zh', '猫', 'HSK1')
    await word('zh', '咖啡', 'HSK2')
    ai.write = () => ({ title: '我的猫', text: '我喜欢猫。'.repeat(8) })

    const response = await write(client, ana, 'zh', 'surpresa')

    response.assertStatus(201)
    assert.equal(data(response).difficulty.newPercent, 0)
    const [{ item }] = ai.writeCalls
    assert.include(item, { dictionary_level: 'HSK 1', topic: 'surprise' })
    assert.sameMembers(item.allowed_vocabulary!, ['我', '喜欢', '猫'])
  })

  test('usuário B não enxerga o texto de A, nem as palavras e os títulos dela', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    ai.write = () => ({ title: 'My cat', text: EASY })

    // Ana estuda "milk" e já tem um texto escrito pela IA
    const pasted = await client
      .post('/sources')
      .json({ language: 'en', title: 'Colado', kind: 'texto', body: 'I like milk.' })
      .loginAs(ana)
    const body = 'I like milk.'
    const charStart = body.indexOf('milk')
    await client
      .post(`/texts/${data(pasted).textId}/marks`)
      .json({ charStart, charEnd: charStart + 4 })
      .loginAs(ana)
    const first = await write(client, ana)
    first.assertStatus(201)
    const second = await write(client, ana)
    second.assertStatus(201)
    assert.deepEqual(ai.writeCalls[1].item.studied_words, ['milk'])
    assert.deepEqual(ai.writeCalls[1].item.previous_titles, ['My cat'])

    // Bia pede o dela: nada da Ana no pedido nem na estante
    const forBia = await write(client, bia)
    forBia.assertStatus(201)
    assert.deepEqual(ai.writeCalls[2].item.studied_words, [])
    assert.deepEqual(ai.writeCalls[2].item.previous_titles, [])
    const shelf = await client.get('/sources').qs({ language: 'en' }).loginAs(bia)
    assert.lengthOf(data(shelf), 1)
  })

  test('valida o pedido e pede login', async ({ client }) => {
    const anonymous = await client
      .post('/sources/write')
      .json({ language: 'en', topic: 'comida', length: 'curto' })
    anonymous.assertStatus(401)

    const ana = await createUser('ana@prosa.test')
    const invalid = await client
      .post('/sources/write')
      .json({ language: 'en', topic: 'comida', length: 'enorme' as 'curto' })
      .loginAs(ana)
    invalid.assertStatus(422)
  })
})

test.group('Texto no meu nível: sem trocar classes do container', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('com os provedores de verdade e sem chave: avisa, sem chamar ninguém, sem 500', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')

    const response = await write(client, ana)

    response.assertStatus(503)
    response.assertBodyContains({ code: 'nao_configurado' })
    assert.lengthOf(await AiCall.all(), 0)
  })
})
