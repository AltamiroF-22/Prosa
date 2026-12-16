import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import type { DefinitionView } from '@prosa/shared'
import AiCall from '#models/ai_call'
import Card from '#models/card'
import Gloss from '#models/gloss'
import Lexeme from '#models/lexeme'
import LexemeReading from '#models/lexeme_reading'
import Occurrence from '#models/occurrence'
import Sense from '#models/sense'
import type User from '#models/user'
import Ai from '#services/ai/ai'
import FakeAiProvider from '#tests/fakes/fake_ai_provider'
import { createUser } from '#tests/helpers'

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

const BODY = 'I like tea. The zorbly cat sleeps.'

/** Uma palavra do dicionário compartilhado com os sentidos do WordNet dados, na ordem. */
async function word(term: string, senses: { pos: string | null; gloss: string }[]) {
  const lexeme = await Lexeme.create({
    language: 'en',
    term,
    sense: '',
    kind: term.includes(' ') ? 'phrase' : 'word',
    level: null,
    frequencyRank: null,
    ownerUserId: null,
  })
  for (const [position, sense] of senses.entries()) {
    await Sense.create({
      lexemeId: lexeme.id,
      language: 'en',
      reading: null,
      partOfSpeech: sense.pos,
      glossEn: sense.gloss,
      glossPt: null,
      source: 'oewn',
      sourceRef: `${term}-${position}`,
      position,
      ownerUserId: null,
    })
  }
  return lexeme
}

async function paste(client: ApiClient, user: User, body = BODY) {
  const response = await client
    .post('/sources')
    .json({ language: 'en', title: 'Notas', kind: 'texto', body })
    .loginAs(user)
  response.assertStatus(201)
  return data(response).textId as number
}

/** Consulta a primeira ocorrência de `term` no texto. */
function lookUp(client: ApiClient, user: User, textId: number, term: string, body = BODY) {
  const at = body.indexOf(term)
  return client
    .get(`/texts/${textId}/definition`)
    .qs({ charStart: at, charEnd: at + term.length })
    .loginAs(user)
}

/** O que consultar não pode criar. */
async function counts() {
  const [lexemes, cards, occurrences, calls] = await Promise.all([
    Lexeme.query().count('* as n'),
    Card.query().count('* as n'),
    Occurrence.query().count('* as n'),
    AiCall.query().count('* as n'),
  ])
  return [lexemes, cards, occurrences, calls].map((rows) => Number(rows[0].$extras.n))
}

test.group('Leitor: ver a definição sem criar card', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('mostra cada sentido com a classe gramatical, sem gravar nada', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const like = await word('like', [
      { pos: 'v', gloss: 'find enjoyable or agreeable' },
      { pos: 'a', gloss: 'resembling or similar' },
    ])
    const textId = await paste(client, ana)
    const before = await counts()

    const response = await lookUp(client, ana, textId, 'like')

    response.assertStatus(200)
    const view = data(response) as DefinitionView
    assert.deepEqual(view.term, { text: 'like', start: 2, end: 6 })
    assert.deepEqual(view.lexeme, { id: like.id, term: 'like', kind: 'word', isOwn: false })
    assert.deepEqual(view.senses, [
      { partOfSpeech: 'v', gloss: 'find enjoyable or agreeable' },
      { partOfSpeech: 'a', gloss: 'resembling or similar' },
    ])
    // a leitura continua sob pedido, como no painel
    assert.notProperty(view, 'readings')
    assert.deepEqual(await counts(), before)
  })

  test('palavra que o dicionário não tem: sem definição e sem lexema novo', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)
    const before = await counts()

    const response = await lookUp(client, ana, textId, 'zorbly')

    response.assertStatus(200)
    assert.deepEqual(data(response), {
      term: { text: 'zorbly', start: BODY.indexOf('zorbly'), end: BODY.indexOf('zorbly') + 6 },
      lexeme: null,
      senses: [],
    })
    assert.deepEqual(await counts(), before)
  })

  test('sem sentidos, usa as definições do WordNet do dicionário', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const tea = await word('tea', [])
    await Gloss.create({
      lexemeId: tea.id,
      language: 'en',
      lang: 'en',
      definition: 'a beverage made by steeping tea leaves in water',
      source: 'oewn',
    })
    await Gloss.create({
      lexemeId: tea.id,
      language: 'en',
      lang: 'pt',
      definition: 'chá',
      source: 'manual',
    })
    const textId = await paste(client, ana)

    const response = await lookUp(client, ana, textId, 'tea')

    response.assertStatus(200)
    // a tradução não vem: só a definição no próprio idioma
    assert.deepEqual(data(response).senses, [
      { partOfSpeech: null, gloss: 'a beverage made by steeping tea leaves in water' },
    ])
  })

  test('um trecho é ajustado às bordas das palavras', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)
    const at = BODY.indexOf('ike te')

    const response = await client
      .get(`/texts/${textId}/definition`)
      .qs({ charStart: at, charEnd: at + 6 })
      .loginAs(ana)

    response.assertStatus(200)
    assert.equal(data(response).term.text, 'like tea')
    assert.isNull(data(response).lexeme)
  })

  test('posição fora do texto é recusada', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const response = await client
      .get(`/texts/${textId}/definition`)
      .qs({ charStart: 0, charEnd: BODY.length + 5 })
      .loginAs(ana)

    response.assertStatus(422)
  })

  test('usuário B não enxerga o texto nem o lexema do usuário A', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const textId = await paste(client, ana)

    // B não consulta o texto de A
    const foreign = await lookUp(client, bia, textId, 'like')
    foreign.assertStatus(404)

    // o lexema que A criou ao marcar não aparece para B
    const at = BODY.indexOf('zorbly')
    const marked = await client
      .post(`/texts/${textId}/marks`)
      .json({ charStart: at, charEnd: at + 6 })
      .loginAs(ana)
    marked.assertStatus(201)
    await Sense.create({
      lexemeId: data(marked).lexeme.id,
      language: 'en',
      reading: null,
      partOfSpeech: 'a',
      glossEn: 'fluffy and odd',
      glossPt: null,
      source: 'ia',
      sourceRef: null,
      position: 0,
      ownerUserId: ana.id,
    })

    const own = data(await lookUp(client, ana, textId, 'zorbly')) as DefinitionView
    assert.isTrue(own.lexeme?.isOwn)
    assert.deepEqual(own.senses, [{ partOfSpeech: 'a', gloss: 'fluffy and odd' }])

    const biaText = await paste(client, bia)
    const other = data(await lookUp(client, bia, biaText, 'zorbly')) as DefinitionView
    assert.isNull(other.lexeme)
    assert.deepEqual(other.senses, [])
  })

  test('sem login, 401', async ({ client }) => {
    const response = await client.get('/texts/1/definition').qs({ charStart: 0, charEnd: 1 })
    response.assertStatus(401)
  })
})

/** Toca na primeira ocorrência de `term` (`glance=true`), como o leitor no modo iniciante. */
function tap(client: ApiClient, user: User, textId: number, term: string, body = BODY) {
  const at = body.indexOf(term)
  return client
    .get(`/texts/${textId}/definition`)
    .qs({ charStart: at, charEnd: at + term.length, glance: true })
    .loginAs(user)
}

test.group('Leitor: tocar na palavra mostra a leitura e o significado (VUL-47)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => () => app.container.restore(Ai))

  test('a leitura e o português do sentido mais comum, sem criar nada nem contar ajuda', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const like = await word('like', [
      { pos: 'v', gloss: 'find enjoyable or agreeable' },
      { pos: 'a', gloss: 'resembling or similar' },
    ])
    await LexemeReading.create({
      lexemeId: like.id,
      language: 'en',
      reading: 'laɪk',
      isPrimary: true,
    })
    const textId = await paste(client, ana)
    const [lexemes, cards, occurrences] = await counts()

    const response = await tap(client, ana, textId, 'like')

    response.assertStatus(200)
    assert.deepEqual((data(response) as DefinitionView).glance, {
      reading: 'laɪk',
      meaning: { lang: 'pt', text: 'pt(find enjoyable or agreeable)' },
      otherSenses: true,
    })
    // só o sentido mais comum vai à IA, e o português fica no sentido, para todos
    assert.lengthOf(ai.glossCalls, 1)
    assert.lengthOf(ai.glossCalls[0].item.senses, 1)
    const after = await counts()
    assert.deepEqual(after.slice(0, 3), [lexemes, cards, occurrences])

    // o segundo toque vem do banco, sem IA
    const again = await tap(client, ana, textId, 'like')
    assert.equal(data(again).glance.meaning.text, 'pt(find enjoyable or agreeable)')
    assert.lengthOf(ai.glossCalls, 1)
  })

  test('sem IA, o significado do dicionário (em inglês); um sentido só não avisa', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await word('tea', [{ pos: 'n', gloss: 'a beverage made by steeping tea leaves' }])
    const textId = await paste(client, ana)

    const response = await tap(client, ana, textId, 'tea')

    response.assertStatus(200)
    assert.deepEqual(data(response).glance, {
      reading: null,
      meaning: { lang: 'en', text: 'a beverage made by steeping tea leaves' },
      otherSenses: false,
    })
  })

  test('o português que já existe vem sem IA', async ({ client, assert }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const tea = await word('tea', [{ pos: 'n', gloss: 'a beverage' }])
    await Sense.query()
      .where('lexeme_id', tea.id)
      .update({ glossPt: 'chá', glossPtSource: 'admin' })
    const textId = await paste(client, ana)

    const response = await tap(client, ana, textId, 'tea')

    assert.deepEqual(data(response).glance.meaning, { lang: 'pt', text: 'chá' })
    assert.lengthOf(ai.glossCalls, 0)
  })

  test('mandarim: o pinyin do sentido mais comum, e avisa as outras leituras', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const xing = await Lexeme.create({
      language: 'zh',
      term: '行',
      sense: '',
      kind: 'word',
      level: '1',
      frequencyRank: null,
      ownerUserId: null,
    })
    for (const [position, [reading, gloss]] of [
      ['xíng', 'to walk'],
      ['háng', 'row'],
    ].entries()) {
      await Sense.create({
        lexemeId: xing.id,
        language: 'zh',
        reading,
        partOfSpeech: null,
        glossEn: gloss,
        glossPt: position === 0 ? 'andar; ir' : null,
        source: 'cc-cedict',
        sourceRef: `行-${position}`,
        position,
        ownerUserId: null,
      })
    }
    const body = '我们行吧。'
    const pasted = await client
      .post('/sources')
      .json({ language: 'zh', title: 'Texto', kind: 'texto', body })
      .loginAs(ana)
    pasted.assertStatus(201)

    const response = await tap(client, ana, data(pasted).textId, '行', body)

    response.assertStatus(200)
    assert.deepEqual(data(response).glance, {
      reading: 'xíng',
      meaning: { lang: 'pt', text: 'andar; ir' },
      otherSenses: true,
    })
  })

  test('com o andaime desligado (avançado), o balão não vem e a IA não é chamada', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    await word('like', [{ pos: 'v', gloss: 'find enjoyable' }])
    const settings = await client
      .patch('/language-settings/en')
      .json({ level: 'avancado' })
      .loginAs(ana)
    settings.assertStatus(200)
    const textId = await paste(client, ana)

    const response = await tap(client, ana, textId, 'like')

    response.assertStatus(200)
    assert.isNull(data(response).glance)
    assert.lengthOf(data(response).senses, 1)
    assert.lengthOf(ai.glossCalls, 0)
  })

  test('palavra que o dicionário não tem: o balão vazio, sem lexema novo', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)
    const before = await counts()

    const response = await tap(client, ana, textId, 'zorbly')

    assert.deepEqual(data(response).glance, { reading: null, meaning: null, otherSenses: false })
    assert.deepEqual(await counts(), before)
  })

  test('usuário B não toca no texto do usuário A', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    await word('like', [{ pos: 'v', gloss: 'find enjoyable' }])
    const textId = await paste(client, ana)

    const response = await tap(client, bia, textId, 'like')

    response.assertStatus(404)
  })
})
