import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import audioConfig from '#config/audio'
import AudioClip from '#models/audio_clip'
import AudioGeneration from '#models/audio_generation'
import Clock, { FixedClock } from '#services/clock'
import TtsProviders from '#services/audio/tts_providers'
import FakeTtsProvider, { fakeAlignment } from '#tests/fakes/fake_tts_provider'
import { createUser } from '#tests/helpers'

type Client = ApiClient
type User = Awaited<ReturnType<typeof createUser>>

const NOON = new Date('2026-03-10T15:00:00Z')
const BODY = "Hello world.\n\n  It's me.  \nBye."

const body = (response: { body(): unknown }) => response.body() as any

async function countRows(query: { count(column: string): any }) {
  const [row] = (await query.count('* as n')) as { $extras: { n: string } }[]
  return Number(row.$extras.n)
}

function useProviders(...providers: FakeTtsProvider[]) {
  app.container.swap(TtsProviders, () => TtsProviders.with(providers))
  return providers
}

async function paste(client: Client, user: User, text = BODY) {
  const response = await client
    .post('/sources')
    .json({ language: 'en', title: 'Texto', kind: 'texto', body: text })
    .loginAs(user)
  response.assertStatus(201)
  return body(response).data.textId as number
}

const piece = (client: Client, user: User, textId: number, n: number) =>
  client.get(`/texts/${textId}/audio/pieces/${n}`).loginAs(user)

const sentence = (client: Client, user: User, textId: number, n: number) =>
  client.get(`/texts/${textId}/audio/sentences/${n}`).loginAs(user)

test.group('API de áudio do texto (Ouvir tudo)', (group) => {
  let disk: ReturnType<typeof drive.fake>

  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    disk = drive.fake('fs')
    return () => {
      app.container.restore(Clock)
      app.container.restore(TtsProviders)
      drive.restore('fs')
    }
  })

  test('com os provedores de verdade, o container monta o serviço (sem 500)', async ({
    client,
    assert,
  }) => {
    // sem troca de provedores: sem chave no .env.test, nao_configurado
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const response = await piece(client, ana, textId, 0)

    response.assertStatus(503)
    assert.equal(body(response).code, 'nao_configurado')
  })

  test('tudo exige login', async ({ client }) => {
    const pieces = await client.get('/texts/1/audio/pieces')
    const one = await client.get('/texts/1/audio/pieces/0')

    pieces.assertStatus(401)
    one.assertStatus(401)
  })

  test('os pedaços: um por parágrafo, com a posição no texto, sem gerar nada', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    const textId = await paste(client, ana)

    const response = await client.get(`/texts/${textId}/audio/pieces`).loginAs(ana)

    response.assertStatus(200)
    const { pieces } = body(response).data
    assert.deepEqual(
      pieces.map((item: { start: number; end: number }) => BODY.slice(item.start, item.end)),
      ['Hello world.', "It's me.", 'Bye.']
    )
    assert.deepEqual(pieces[1], { start: 16, end: 24, paragraph: 1 })
    assert.lengthOf(provider.calls, 0)
  })

  test('um pedaço: gera com o tempo, e cada palavra vem com a posição no texto inteiro', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a', { usdPer1kChars: 0.5 }))
    const textId = await paste(client, ana)

    const response = await piece(client, ana, textId, 1)

    response.assertStatus(200)
    const data = body(response).data
    assert.include(data, {
      index: 1,
      start: 16,
      end: 24,
      paragraph: 1,
      cached: false,
      provider: 'a',
    })
    // o caractere i do pedaço vai de i × 50 ms a (i + 1) × 50 ms
    assert.deepEqual(data.words, [
      { start: 16, end: 20, t0: 0, t1: 0.2 },
      { start: 21, end: 23, t0: 0.25, t1: 0.35 },
    ])
    assert.equal(provider.calls[0].text, "It's me.")
    assert.isTrue(provider.calls[0].timed)

    const clip = await AudioClip.query().firstOrFail()
    assert.deepEqual(clip.alignment, fakeAlignment("It's me."))
    disk.assertExists(clip.path)
    const generation = await AudioGeneration.query().firstOrFail()
    assert.equal(generation.chars, 8)
  })

  test('cache: o mesmo pedaço de novo vem com o tempo, sem gerar', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    const textId = await paste(client, ana)

    const first = body(await piece(client, ana, textId, 0)).data
    const again = body(await piece(client, ana, textId, 0)).data

    assert.isFalse(first.cached)
    assert.isTrue(again.cached)
    assert.deepEqual(again.words, first.words)
    assert.lengthOf(provider.calls, 1)
    assert.equal(await countRows(AudioGeneration.query()), 1)
  })

  test('áudio já salvo sem o tempo: gera de novo e troca o arquivo na mesma linha', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    const textId = await paste(client, ana)

    // a palavra solta / o "Ouvir" de antes: sem o tempo
    const before = await client.get('/audio').qs({ text: 'Bye.', language: 'en' }).loginAs(ana)
    before.assertStatus(200)
    const old = await AudioClip.query().firstOrFail()
    assert.isNull(old.alignment)

    const response = await piece(client, ana, textId, 2)

    response.assertStatus(200)
    assert.isFalse(body(response).data.cached)
    assert.lengthOf(body(response).data.words, 1)
    const clips = await AudioClip.all()
    assert.lengthOf(clips, 1)
    assert.equal(clips[0].id, old.id)
    assert.deepEqual(clips[0].alignment, fakeAlignment('Bye.'))
    assert.notEqual(clips[0].path, old.path)
    disk.assertMissing(old.path)
    disk.assertExists(clips[0].path)
    assert.equal(await countRows(AudioGeneration.query()), 2)

    // e o pedido sem tempo usa o arquivo novo, sem gerar
    const plain = await client.get('/audio').qs({ text: 'Bye.', language: 'en' }).loginAs(ana)
    assert.isTrue(body(plain).data.cached)
    assert.lengthOf(provider.calls, 2)
  })

  test('parágrafo maior que o limite: frases juntas, com as vizinhas do mesmo parágrafo como contexto', async ({
    client,
    assert,
    cleanup,
  }) => {
    const before = audioConfig.maxTextChars
    audioConfig.maxTextChars = 30
    cleanup(() => {
      audioConfig.maxTextChars = before
    })
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    const text = 'I like tea. She likes coffee. We all like water.\nNext one.'
    const textId = await paste(client, ana, text)

    const pieces = body(await client.get(`/texts/${textId}/audio/pieces`).loginAs(ana)).data.pieces
    for (const index of [0, 1, 2]) {
      const response = await piece(client, ana, textId, index)
      response.assertStatus(200)
    }

    assert.deepEqual(
      pieces.map((item: { paragraph: number }) => item.paragraph),
      [0, 0, 1]
    )
    assert.deepEqual(
      provider.calls.map((call) => [call.text, call.context]),
      [
        ['I like tea. She likes coffee.', { previous: undefined, next: 'We all like water.' }],
        ['We all like water.', { previous: 'I like tea. She likes coffee.', next: undefined }],
        ['Next one.', { previous: undefined, next: undefined }],
      ]
    )
  })

  test('pedaço que não existe: 404', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(new FakeTtsProvider('a'))
    const textId = await paste(client, ana)

    const response = await piece(client, ana, textId, 3)

    response.assertStatus(404)
  })

  test('sem áudio: responde o motivo, como GET /audio', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(new FakeTtsProvider('a', { fail: () => 'sem_credito' }))
    const textId = await paste(client, ana)

    const response = await piece(client, ana, textId, 0)

    response.assertStatus(503)
    assert.equal(body(response).code, 'sem_credito')
  })

  test('usuário B não enxerga nem gera o áudio do texto do usuário A', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    const textId = await paste(client, ana)
    const own = await piece(client, ana, textId, 0)
    own.assertStatus(200)

    const pieces = await client.get(`/texts/${textId}/audio/pieces`).loginAs(bia)
    const one = await piece(client, bia, textId, 0)

    pieces.assertStatus(404)
    one.assertStatus(404)
    assert.lengthOf(provider.calls, 1)
    assert.equal(await countRows(AudioClip.query().where('user_id', bia.id)), 0)
  })
})

test.group('API de áudio do texto (shadowing, frase por frase)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    drive.fake('fs')
    return () => {
      app.container.restore(Clock)
      app.container.restore(TtsProviders)
      drive.restore('fs')
    }
  })

  test('com os provedores de verdade, o container monta o serviço (sem 500)', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana)

    const response = await sentence(client, ana, textId, 0)

    response.assertStatus(503)
    assert.equal(body(response).code, 'nao_configurado')
  })

  test('tudo exige login', async ({ client }) => {
    const list = await client.get('/texts/1/audio/sentences')
    const one = await client.get('/texts/1/audio/sentences/0')

    list.assertStatus(401)
    one.assertStatus(401)
  })

  test('as frases: uma por pedaço, com o parágrafo, sem gerar nada', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    const text = 'I like tea. She likes coffee.\nBye.'
    const textId = await paste(client, ana, text)

    const response = await client.get(`/texts/${textId}/audio/sentences`).loginAs(ana)

    response.assertStatus(200)
    const { pieces } = body(response).data
    assert.deepEqual(
      pieces.map((item: { start: number; end: number }) => text.slice(item.start, item.end)),
      ['I like tea.', 'She likes coffee.', 'Bye.']
    )
    assert.deepEqual(
      pieces.map((item: { paragraph: number }) => item.paragraph),
      [0, 0, 1]
    )
    assert.lengthOf(provider.calls, 0)
  })

  test('uma frase: gerada inteira e sozinha, com as vizinhas do parágrafo como contexto e o tempo de cada palavra', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    const text = 'I like tea. She likes coffee.\nBye.'
    const textId = await paste(client, ana, text)

    const response = await sentence(client, ana, textId, 1)

    response.assertStatus(200)
    const data = body(response).data
    assert.include(data, { index: 1, start: 12, end: 29, paragraph: 0, cached: false })
    assert.deepEqual(data.words[0], { start: 12, end: 15, t0: 0, t1: 0.15 })
    assert.lengthOf(data.words, 3)
    assert.deepEqual(provider.calls[0].text, 'She likes coffee.')
    assert.deepEqual(provider.calls[0].context, { previous: 'I like tea.', next: undefined })
    assert.isTrue(provider.calls[0].timed)

    // de novo: do cache
    const again = body(await sentence(client, ana, textId, 1)).data
    assert.isTrue(again.cached)
    assert.lengthOf(provider.calls, 1)
  })

  test('frase que não existe: 404', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(new FakeTtsProvider('a'))
    const textId = await paste(client, ana, 'One. Two.')

    const response = await sentence(client, ana, textId, 2)

    response.assertStatus(404)
  })

  test('usuário B não enxerga nem gera o áudio das frases do texto do usuário A', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    const textId = await paste(client, ana)

    const list = await client.get(`/texts/${textId}/audio/sentences`).loginAs(bia)
    const one = await sentence(client, bia, textId, 0)

    list.assertStatus(404)
    one.assertStatus(404)
    assert.lengthOf(provider.calls, 0)
    assert.equal(await countRows(AudioClip.query().where('user_id', bia.id)), 0)
  })
})

const timed = (client: Client, user: User, text: string) =>
  client.get('/audio/timed').qs({ text, language: 'en' }).loginAs(user)

test.group('API de áudio com o tempo de cada palavra (frase solta, revisão)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    drive.fake('fs')
    return () => {
      app.container.restore(Clock)
      app.container.restore(TtsProviders)
      drive.restore('fs')
    }
  })

  test('com os provedores de verdade, o container monta o serviço (sem 500)', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')

    const response = await timed(client, ana, 'I like potatoes.')

    response.assertStatus(503)
    assert.equal(body(response).code, 'nao_configurado')
  })

  test('exige login e valida o texto', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')

    const anonymous = await client.get('/audio/timed').qs({ text: 'hi', language: 'en' })
    const empty = await timed(client, ana, '   ')
    const long = await timed(client, ana, 'a'.repeat(audioConfig.maxTextChars + 1))

    anonymous.assertStatus(401)
    empty.assertStatus(422)
    long.assertStatus(422)
  })

  test('gera com o tempo, cada palavra com a posição na frase sem os espaços das pontas', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))

    const response = await timed(client, ana, "  It's me.  ")

    response.assertStatus(200)
    const data = body(response).data
    assert.include(data, { cached: false, provider: 'a' })
    assert.deepEqual(data.words, [
      { start: 0, end: 4, t0: 0, t1: 0.2 },
      { start: 5, end: 7, t0: 0.25, t1: 0.35 },
    ])
    assert.equal(provider.calls[0].text, "It's me.")
    assert.isTrue(provider.calls[0].timed)

    // de novo: o mesmo arquivo, com o tempo, sem gerar
    const again = await timed(client, ana, "It's me.")
    assert.isTrue(body(again).data.cached)
    assert.deepEqual(body(again).data.words, data.words)
    assert.lengthOf(provider.calls, 1)
  })

  test('sem áudio: responde o motivo, como GET /audio', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(new FakeTtsProvider('a', { fail: () => 'sem_credito' }))

    const response = await timed(client, ana, 'I like potatoes.')

    response.assertStatus(503)
    assert.equal(body(response).code, 'sem_credito')
  })

  test('usuário B não reaproveita o áudio do usuário A', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))

    const fromAna = await timed(client, ana, 'A private sentence.')
    const fromBia = await timed(client, bia, 'A private sentence.')

    fromBia.assertStatus(200)
    assert.isFalse(body(fromBia).data.cached)
    assert.notEqual(body(fromBia).data.url, body(fromAna).data.url)
    assert.lengthOf(provider.calls, 2)
    assert.equal(await countRows(AudioClip.query().where('user_id', bia.id)), 1)
  })
})
