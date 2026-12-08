import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import type { DefinitionView } from '@prosa/shared'
import AiCall from '#models/ai_call'
import Card from '#models/card'
import Gloss from '#models/gloss'
import Lexeme from '#models/lexeme'
import Occurrence from '#models/occurrence'
import Sense from '#models/sense'
import type User from '#models/user'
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
