import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import ace from '@adonisjs/core/services/ace'
import testUtils from '@adonisjs/core/services/test_utils'
import type { LanguageCode } from '@prosa/shared'
import Card from '#models/card'
import Deck from '#models/deck'
import Gloss from '#models/gloss'
import Lexeme from '#models/lexeme'
import LexemeReading from '#models/lexeme_reading'
import Occurrence from '#models/occurrence'
import Text from '#models/text'
import Clock, { FixedClock } from '#services/clock'
import DictionaryImportEn from '../../commands/dictionary_import_en.js'
import DictionaryImportZh from '../../commands/dictionary_import_zh.js'
import { createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

/** Corpo da resposta. Os tipos gerados não enxergam tudo o que o serviço devolve. */
const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

async function word(language: LanguageCode, term: string, ownerUserId: number | null = null) {
  return Lexeme.create({
    language,
    term,
    sense: '',
    kind: 'word',
    level: null,
    frequencyRank: null,
    ownerUserId,
  })
}

type Client = ApiClient
type User = Awaited<ReturnType<typeof createUser>>

async function paste(
  client: Client,
  user: User,
  language: LanguageCode,
  body: string,
  title = 'Texto'
) {
  const response = await client
    .post('/sources')
    .json({ language, title, kind: 'texto', body })
    .loginAs(user)
  response.assertStatus(201)
  return data(response)
}

/** Marca do início ao fim de `fragment` (a primeira vez que ele aparece no texto). */
async function mark(client: Client, user: User, textId: number, body: string, fragment: string) {
  const charStart = body.indexOf(fragment)
  return client
    .post(`/texts/${textId}/marks`)
    .json({ charStart, charEnd: charStart + fragment.length })
    .loginAs(user)
}

test.group('Fontes e leitor', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restore(Clock)
  })

  test('colar um texto cria fonte, texto e baralho, e guarda o texto como veio', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const body = '  Trust is built   slowly.\n\nIt’s lost fast!  '

    const response = await client
      .post('/sources')
      .json({
        language: 'en',
        title: 'Remote teams',
        kind: 'conversa',
        url: 'https://example.com/post',
        body,
      })
      .loginAs(ana)

    response.assertStatus(201)
    const source = data(response)
    assert.equal(source.title, 'Remote teams')
    assert.equal(source.kind, 'conversa')
    // Trust, is, built, slowly, It’s, lost, fast
    assert.equal(source.wordCount, 7)
    assert.equal(source.coverage, 0)

    const text = await Text.findOrFail(source.textId)
    assert.equal(text.body, body)
    const deck = await Deck.findByOrFail('text_id', text.id)
    assert.equal(deck.name, 'Remote teams')
    assert.equal(deck.userId, ana.id)
  })

  test('valida o que é colado', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    const base = { language: 'en', title: 'T', kind: 'texto', body: 'Hello there' }

    const noWords = await client
      .post('/sources')
      .json({ ...base, body: '123 — ... !!!' })
      .loginAs(ana)
    const badKind = await client
      .post('/sources')
      .json({ ...base, kind: 'video' } as never)
      .loginAs(ana)
    const badUrl = await client
      .post('/sources')
      .json({ ...base, url: 'não é link' })
      .loginAs(ana)

    noWords.assertStatus(422)
    noWords.assertBodyContains({ errors: [{ field: 'body' }] })
    badKind.assertStatus(422)
    badUrl.assertStatus(422)
  })

  test('GET /sources lista só o idioma pedido, com tipo e cobertura', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await paste(client, ana, 'en', 'Hello world', 'Inglês')
    await paste(client, ana, 'zh', '你好。', '中文')

    const response = await client.get('/sources').qs({ language: 'en' }).loginAs(ana)

    response.assertStatus(200)
    const list = data(response)
    assert.lengthOf(list, 1)
    assert.equal(list[0].title, 'Inglês')
    assert.properties(list[0], ['kind', 'coverage', 'wordCount', 'progress', 'textId'])
  })

  test('marcar uma palavra (clique) cria o card e a ocorrência com a frase de origem', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const trust = await word('en', 'trust')
    const body = 'People talk a lot. Trust is built slowly. Then it breaks.'
    const source = await paste(client, ana, 'en', body)

    // clique: uma posição só dentro da palavra
    const at = body.indexOf('Trust') + 2
    const response = await client
      .post(`/texts/${source.textId}/marks`)
      .json({ charStart: at, charEnd: at + 1 })
      .loginAs(ana)

    response.assertStatus(201)
    const result = data(response)
    assert.equal(result.lexeme.id, trust.id)
    assert.equal(result.lexeme.kind, 'word')
    assert.isFalse(result.lexeme.isOwn)
    assert.equal(result.occurrence.start, body.indexOf('Trust'))
    assert.equal(result.occurrence.end, body.indexOf('Trust') + 5)
    assert.equal(result.occurrence.sentence, 'Trust is built slowly.')
    assert.equal(result.card.step, 1)
    assert.equal(result.card.state, 'user')

    const card = await Card.findOrFail(result.card.id)
    assert.equal(card.example, 'Trust is built slowly.')

    const queue = await client.get('/queue').qs({ language: 'en' }).loginAs(ana)
    assert.deepEqual(
      data(queue).items.map((item: any) => item.card.id),
      [card.id]
    )
  })

  test('marcar de novo o mesmo lugar não duplica', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    await word('en', 'trust')
    const body = 'Trust matters.'
    const source = await paste(client, ana, 'en', body)

    const first = await mark(client, ana, source.textId, body, 'Trust')
    const second = await mark(client, ana, source.textId, body, 'Trust')

    first.assertStatus(201)
    second.assertStatus(200)
    assert.lengthOf(await Card.all(), 1)
    assert.lengthOf(await Occurrence.all(), 1)
  })

  test('arrastar sobre várias palavras marca o trecho (phrase) como lexema do usuário', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const body = 'We need to Build   Trust slowly.'
    const source = await paste(client, ana, 'en', body)

    // arraste começando no meio de "Build" e terminando no meio de "Trust"
    const response = await client
      .post(`/texts/${source.textId}/marks`)
      .json({ charStart: body.indexOf('uild'), charEnd: body.indexOf('rust') })
      .loginAs(ana)

    response.assertStatus(201)
    const result = data(response)
    assert.equal(result.lexeme.kind, 'phrase')
    assert.equal(result.lexeme.term, 'build trust')
    assert.isTrue(result.lexeme.isOwn)
    assert.equal(body.slice(result.occurrence.start, result.occurrence.end), 'Build   Trust')

    const lexeme = await Lexeme.findOrFail(result.lexeme.id)
    assert.equal(lexeme.ownerUserId, ana.id)

    const view = await client.get(`/texts/${source.textId}`).loginAs(ana)
    assert.deepEqual(
      data(view).marks.map((m: any) => [m.kind, m.start, m.end]),
      [['phrase', result.occurrence.start, result.occurrence.end]]
    )
  })

  test('a mesma palavra marcada em dois textos: um card, duas ocorrências', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await word('zh', '了解')
    const first = '我了解你。'
    const second = '他们不了解这个问题。'
    const one = await paste(client, ana, 'zh', first)
    const two = await paste(client, ana, 'zh', second)

    const a = await mark(client, ana, one.textId, first, '了解')
    const b = await mark(client, ana, two.textId, second, '了解')

    a.assertStatus(201)
    b.assertStatus(201)
    assert.equal(data(a).card.id, data(b).card.id)
    assert.lengthOf(await Card.all(), 1)
    const occurrences = await Occurrence.query().orderBy('id')
    assert.deepEqual(
      occurrences.map((o) => o.sentence),
      ['我了解你。', '他们不了解这个问题。']
    )
  })

  test('palavra fora do dicionário vira lexema do usuário, invisível para outro', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const body = 'That was a flibbertigibbet move.'
    const anaSource = await paste(client, ana, 'en', body)
    const biaSource = await paste(client, bia, 'en', body)

    const marked = await mark(client, ana, anaSource.textId, body, 'flibbertigibbet')
    marked.assertStatus(201)
    assert.isTrue(data(marked).lexeme.isOwn)

    // no texto da Ana a palavra já tem lexema; no da Bia, não
    const anaView = data(await client.get(`/texts/${anaSource.textId}`).loginAs(ana))
    const biaView = data(await client.get(`/texts/${biaSource.textId}`).loginAs(bia))
    const tokenOf = (view: any) => view.tokens.find((t: any) => t.text === 'flibbertigibbet')
    assert.equal(tokenOf(anaView).lexemeId, data(marked).lexeme.id)
    assert.isNull(tokenOf(biaView).lexemeId)

    // e a Bia, ao marcar, ganha o próprio lexema, não o da Ana
    const biaMark = await mark(client, bia, biaSource.textId, body, 'flibbertigibbet')
    assert.notEqual(data(biaMark).lexeme.id, data(marked).lexeme.id)
  })

  test('ajuda sob pedido: leitura e tradução escondidas, cada pedido soma em help_reveals', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const lexeme = await word('zh', '了解')
    await LexemeReading.create({
      lexemeId: lexeme.id,
      language: 'zh',
      reading: 'liǎo jiě',
      isPrimary: true,
    })
    await Gloss.create({
      lexemeId: lexeme.id,
      language: 'zh',
      lang: 'en',
      definition: 'to understand',
      source: 'cc-cedict',
    })
    const body = '我了解你。'
    const source = await paste(client, ana, 'zh', body)

    const marked = data(await mark(client, ana, source.textId, body, '了解'))
    // o painel não traz a ajuda, só diz que ela existe
    assert.notProperty(marked.lexeme, 'readings')
    assert.deepEqual(marked.lexeme.definitions, [])
    assert.isTrue(marked.lexeme.hasReading)
    assert.isTrue(marked.lexeme.hasTranslation)
    assert.notInclude(JSON.stringify(marked), 'liǎo')
    assert.notInclude(JSON.stringify(marked), 'understand')

    const reading = await client
      .post(`/cards/${marked.card.id}/reveal`)
      .json({ what: 'reading' })
      .loginAs(ana)
    const translation = await client
      .post(`/cards/${marked.card.id}/reveal`)
      .json({ what: 'translation' })
      .loginAs(ana)

    reading.assertStatus(200)
    assert.deepEqual(data(reading).readings, [{ reading: 'liǎo jiě', isPrimary: true }])
    assert.deepEqual(data(translation).translations, [{ lang: 'en', definition: 'to understand' }])
    assert.equal(data(translation).helpReveals, 2)
    const card = await Card.findOrFail(marked.card.id)
    assert.equal(card.helpReveals, 2)
  })

  test('inglês: a definição em inglês aparece direto; o português é pedido', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const lexeme = await word('en', 'trust')
    await Gloss.create({
      lexemeId: lexeme.id,
      language: 'en',
      lang: 'en',
      definition: 'firm belief in the reliability of someone',
      source: 'oewn',
    })
    await Gloss.create({
      lexemeId: lexeme.id,
      language: 'en',
      lang: 'pt',
      definition: 'confiança',
      source: 'manual',
    })
    const body = 'Trust matters.'
    const source = await paste(client, ana, 'en', body)

    const marked = data(await mark(client, ana, source.textId, body, 'Trust'))

    assert.deepEqual(marked.lexeme.definitions, ['firm belief in the reliability of someone'])
    assert.isTrue(marked.lexeme.hasTranslation)
    assert.notInclude(JSON.stringify(marked), 'confiança')
    assert.equal(marked.card.helpReveals, 0)

    const pt = await client
      .post(`/cards/${marked.card.id}/reveal`)
      .json({ what: 'translation' })
      .loginAs(ana)
    assert.deepEqual(data(pt).translations, [{ lang: 'pt', definition: 'confiança' }])
  })

  test('o progresso de leitura só aumenta', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const source = await paste(client, ana, 'en', 'Hello world')
    const send = (progress: number) =>
      client.patch(`/texts/${source.textId}/progress`).json({ progress }).loginAs(ana)

    await send(40)
    await send(20)
    const last = await send(55)

    assert.equal(data(last).progress, 55)
    const text = await Text.findOrFail(source.textId)
    assert.equal(text.progress, 55)
  })

  test('a cobertura conta as palavras com card no degrau ≥ 3', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const trust = await word('en', 'trust')
    await word('en', 'matters')
    const body = 'Trust matters. Trust wins.'
    const first = await paste(client, ana, 'en', body)
    const marked = data(await mark(client, ana, first.textId, body, 'Trust'))
    await Card.query().where('id', marked.card.id).update({ step: 3 })

    const second = await paste(client, ana, 'en', body, 'De novo')

    // "Trust" aparece 2 vezes em 4 palavras
    assert.equal(second.coverage, 50)
    assert.equal(trust.term, 'trust')
  })

  test('isolamento: B não vê fonte, texto, card nem ocorrência de A', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    await word('en', 'trust')
    const body = 'Trust matters.'
    const source = await paste(client, ana, 'en', body)
    const marked = data(await mark(client, ana, source.textId, body, 'Trust'))

    const list = await client.get('/sources').qs({ language: 'en' }).loginAs(bia)
    const view = await client.get(`/texts/${source.textId}`).loginAs(bia)
    const markAsBia = await mark(client, bia, source.textId, body, 'Trust')
    const progress = await client
      .patch(`/texts/${source.textId}/progress`)
      .json({ progress: 90 })
      .loginAs(bia)
    const reveal = await client
      .post(`/cards/${marked.card.id}/reveal`)
      .json({ what: 'reading' })
      .loginAs(bia)
    const queue = await client.get('/queue').qs({ language: 'en' }).loginAs(bia)

    assert.lengthOf(data(list), 0)
    view.assertStatus(404)
    markAsBia.assertStatus(404)
    progress.assertStatus(404)
    reveal.assertStatus(404)
    assert.lengthOf(data(queue).items, 0)

    // nada de A mudou nem ganhou dono novo
    assert.lengthOf(await Occurrence.all(), 1)
    const card = await Card.findOrFail(marked.card.id)
    assert.equal(card.helpReveals, 0)
    const text = await Text.findOrFail(source.textId)
    assert.equal(text.progress, 0)

    // o texto da Bia com a mesma palavra não mostra a marca da Ana
    const biaSource = await paste(client, bia, 'en', body)
    const biaView = data(await client.get(`/texts/${biaSource.textId}`).loginAs(bia))
    assert.lengthOf(biaView.marks, 0)
    assert.isTrue(biaView.tokens.every((t: any) => t.cardId === null))
  })
})

test.group('Fontes e leitor: textos reais com o dicionário carregado', (group) => {
  group.setup(async () => {
    // truncate() devolve a limpeza que roda no fim do grupo
    const cleanup = await testUtils.db().truncate()
    ace.ui.switchMode('raw')
    for (const command of [DictionaryImportZh, DictionaryImportEn]) {
      const run = await ace.create(command, [])
      await run.exec()
      run.assertSucceeded()
    }
    ace.ui.switchMode('normal')
    return cleanup
  })
  group.each.timeout(60_000)

  test('colar um texto em inglês e um em mandarim sai com cards na fila', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')

    const en =
      "Remote teams don't fail because people are lazy. They fail because trust is built slowly and lost fast."
    const zh = '我们的老板很热情。他不了解这个问题，但是他想帮助我们。'
    const enSource = await paste(client, ana, 'en', en, 'Remote teams')
    const zhSource = await paste(client, ana, 'zh', zh, '老板')

    const enMarks = [
      await mark(client, ana, enSource.textId, en, 'trust'),
      await mark(client, ana, enSource.textId, en, 'built slowly'),
    ]
    const zhMarks = [
      await mark(client, ana, zhSource.textId, zh, '问题'),
      await mark(client, ana, zhSource.textId, zh, '帮助'),
    ]
    for (const response of [...enMarks, ...zhMarks]) response.assertStatus(201)

    // 了解 é do nível 4 do HSK 3.0, fora da carga (1 a 3): vira lexema do usuário
    const outside = await mark(client, ana, zhSource.textId, zh, '了解')
    outside.assertStatus(201)
    assert.isTrue(data(outside).lexeme.isOwn)

    // palavras do dicionário compartilhado, com leitura disponível sob pedido
    assert.isFalse(data(enMarks[0]).lexeme.isOwn)
    assert.isFalse(data(zhMarks[0]).lexeme.isOwn)
    assert.isTrue(data(zhMarks[0]).lexeme.hasReading)
    assert.equal(data(enMarks[1]).lexeme.kind, 'phrase')

    const enQueue = data(await client.get('/queue').qs({ language: 'en' }).loginAs(ana))
    const zhQueue = data(await client.get('/queue').qs({ language: 'zh' }).loginAs(ana))
    assert.sameMembers(
      enQueue.items.map((item: any) => item.card.lexeme.term),
      ['trust', 'built slowly']
    )
    assert.sameMembers(
      zhQueue.items.map((item: any) => item.card.lexeme.term),
      ['问题', '帮助', '了解']
    )

    // a leitura do card vem do dicionário (pinyin do HSK), nunca da segmentação
    const reveal = data(
      await client
        .post(`/cards/${data(zhMarks[0]).card.id}/reveal`)
        .json({ what: 'reading' })
        .loginAs(ana)
    )
    assert.deepEqual(
      reveal.readings.map((r: any) => r.reading),
      ['wèn tí']
    )
  })
})
