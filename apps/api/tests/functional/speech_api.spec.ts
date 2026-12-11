import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import speechConfig from '#config/speech'
import SpeechTranscription from '#models/speech_transcription'
import Clock, { FixedClock } from '#services/clock'
import ApiKeyStore from '#services/keys/api_key_store'
import SttProviders from '#services/speech/stt_providers'
import FakeSttProvider, { fakeWebm } from '#tests/fakes/fake_stt_provider'
import { createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

type User = Awaited<ReturnType<typeof createUser>>

/** Troca os provedores de transcrição pelos simulados, na ordem dada. */
function useProviders(...providers: FakeSttProvider[]) {
  app.container.swap(SttProviders, () => SttProviders.with(providers))
  return providers
}

/** Manda uma "gravação" webm: o provedor falso devolve o que se "disse". */
function speak(
  client: ApiClient,
  user: User | null,
  said: string,
  fields: Record<string, string | number> = {},
  file: Buffer = fakeWebm(said)
) {
  const request = client
    .post('/speech/transcriptions')
    .fields({ language: 'en', durationMs: 2000, ...fields })
    .file('audio', file, { filename: 'fala.webm', contentType: 'audio/webm' })
  return user ? request.loginAs(user) : request
}

async function saveKey(user: User, apiKey: string) {
  const store = await app.container.make(ApiKeyStore)
  await store.put(user, 'elevenlabs', apiKey)
}

function setLimit(
  name: 'userDailySeconds' | 'monthlySeconds',
  value: number,
  cleanup: (fn: () => void) => void
) {
  const before = speechConfig[name]
  speechConfig[name] = value
  cleanup(() => {
    speechConfig[name] = before
  })
}

const body = (response: { body(): unknown }) => response.body() as any

test.group('API de transcrição (resposta falada)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => {
      app.container.restore(Clock)
      app.container.restore(SttProviders)
    }
  })

  test('com os provedores de verdade, o container monta o serviço (sem 500)', async ({
    client,
    assert,
  }) => {
    // sem troca: o .env.test não tem ELEVENLABS_API_KEY, então não há transcrição
    const ana = await createUser('ana@prosa.test')

    const settings = await client.get('/speech/settings').loginAs(ana)
    const response = await speak(client, ana, 'hello')

    settings.assertStatus(200)
    assert.isFalse(body(settings).data.available)
    response.assertStatus(503)
    assert.equal(body(response).code, 'nao_configurado')
  })

  test('tudo exige login', async ({ client }) => {
    const settings = await client.get('/speech/settings')
    const response = await speak(client, null, 'hello')

    settings.assertStatus(401)
    response.assertStatus(401)
  })

  test('transcreve com a chave do app e registra o tempo, sem guardar a gravação', async ({
    client,
    assert,
  }) => {
    const [scribe] = useProviders(new FakeSttProvider('elevenlabs'))
    const ana = await createUser('ana@prosa.test')

    const response = await speak(client, ana, 'She don’t like coffee', { durationMs: 3000 })

    response.assertStatus(200)
    assert.deepEqual(body(response).data, { text: 'She don’t like coffee', provider: 'elevenlabs' })
    assert.equal(scribe.calls.length, 1)
    assert.include(scribe.calls[0], {
      apiKey: 'chave-do-app',
      language: 'en',
      contentType: 'audio/webm',
    })
    const row = await SpeechTranscription.query().firstOrFail()
    assert.include(row.serialize(), {
      userId: ana.id,
      provider: 'elevenlabs',
      keyOwner: 'app',
      durationMs: 3000,
      model: 'scribe-falso',
    })
    assert.equal(Number(row.costUsd), 0.0003)

    const settings = await client.get('/speech/settings').loginAs(ana)
    assert.include(body(settings).data, { available: true, appSecondsToday: 3 })
  })

  test('a chave do usuário vem antes; se ela falha, passa para a do app', async ({
    client,
    assert,
  }) => {
    const [scribe] = useProviders(
      new FakeSttProvider('elevenlabs', {
        fail: (request) => (request.apiKey === 'chave-sem-credito' ? 'sem_credito' : null),
      })
    )
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    await saveKey(ana, 'chave-da-ana')
    await saveKey(bia, 'chave-sem-credito')

    const own = await speak(client, ana, 'I goed home')
    const fallback = await speak(client, bia, 'We watch a movie')

    own.assertStatus(200)
    fallback.assertStatus(200)
    assert.deepEqual(
      scribe.calls.map((call) => call.apiKey),
      ['chave-da-ana', 'chave-sem-credito', 'chave-do-app']
    )
    const rows = await SpeechTranscription.query().orderBy('id')
    assert.deepEqual(
      rows.map((row) => [row.userId, row.keyOwner]),
      [
        [ana.id, 'user'],
        [bia.id, 'app'],
      ]
    )
  })

  test('o limite do dia vale só para a chave do app, e cada usuário tem o seu', async ({
    client,
    assert,
    cleanup,
  }) => {
    useProviders(new FakeSttProvider('elevenlabs'))
    // 2 s por dia: a primeira gravação (2 s) gasta tudo
    setLimit('userDailySeconds', 2, cleanup)
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')

    const first = await speak(client, ana, 'one')
    const second = await speak(client, ana, 'two')
    const settings = await client.get('/speech/settings').loginAs(ana)
    // o gasto da Ana não conta para a Bia
    const other = await speak(client, bia, 'three')
    await saveKey(ana, 'chave-da-ana')
    const own = await speak(client, ana, 'four')

    first.assertStatus(200)
    second.assertStatus(429)
    assert.equal(body(second).code, 'limite_usuario')
    assert.isFalse(body(settings).data.available)
    other.assertStatus(200)
    own.assertStatus(200)
  })

  test('o teto do mês soma todos os usuários', async ({ client, assert, cleanup }) => {
    useProviders(new FakeSttProvider('elevenlabs'))
    setLimit('monthlySeconds', 3, cleanup)
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')

    const first = await speak(client, ana, 'one')
    const second = await speak(client, bia, 'two')

    first.assertStatus(200)
    second.assertStatus(429)
    assert.equal(body(second).code, 'teto_mensal')
  })

  test('provedor fora do ar: 503 e a tela volta para a resposta escrita', async ({
    client,
    assert,
  }) => {
    useProviders(new FakeSttProvider('elevenlabs', { fail: () => 'provedor_fora' }))
    const ana = await createUser('ana@prosa.test')

    const response = await speak(client, ana, 'hello')

    response.assertStatus(503)
    assert.equal(body(response).code, 'provedor_fora')
    assert.lengthOf(await SpeechTranscription.all(), 0)
  })

  test('valida o idioma, a duração e o arquivo', async ({ client, assert }) => {
    const [scribe] = useProviders(new FakeSttProvider('elevenlabs'))
    const ana = await createUser('ana@prosa.test')

    const language = await speak(client, ana, 'hi', { language: 'xx' })
    const tooLong = await speak(client, ana, 'hi', { durationMs: 120_000 })
    // texto com nome de webm: quem decide o formato são os bytes, não o nome
    const format = await speak(client, ana, 'hi', {}, Buffer.from('não é áudio'))
    const missing = await client
      .post('/speech/transcriptions')
      .fields({ language: 'en', durationMs: 2000 })
      .loginAs(ana)

    language.assertStatus(422)
    tooLong.assertStatus(422)
    format.assertStatus(422)
    missing.assertStatus(422)
    assert.equal(scribe.calls.length, 0)
  })
})
