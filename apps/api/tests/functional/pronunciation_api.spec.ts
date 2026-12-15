import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import pronunciationConfig from '#config/pronunciation'
import Attempt from '#models/attempt'
import PronunciationAssessment from '#models/pronunciation_assessment'
import Clock, { FixedClock } from '#services/clock'
import PronunciationProviders from '#services/speech/pronunciation_providers'
import FakePronunciationProvider, { fakeWav } from '#tests/fakes/fake_pronunciation_provider'
import { fakeWebm } from '#tests/fakes/fake_stt_provider'
import { createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

type User = Awaited<ReturnType<typeof createUser>>

/** Troca os provedores de nota de pronúncia pelos simulados, na ordem dada. */
function useProviders(...providers: FakePronunciationProvider[]) {
  app.container.swap(PronunciationProviders, () => PronunciationProviders.with(providers))
  return providers
}

/** Manda a gravação em WAV e o que a pessoa disse. */
function pronounce(
  client: ApiClient,
  user: User | null,
  text: string,
  fields: Record<string, string | number> = {},
  file: Buffer = fakeWav()
) {
  const request = client
    .post('/speech/pronunciations')
    .fields({ language: 'en', durationMs: 2000, text, ...fields })
    .file('audio', file, { filename: 'fala.wav', contentType: 'audio/wav' })
  return user ? request.loginAs(user) : request
}

function setLimit(
  name: 'userDailySeconds' | 'monthlySeconds',
  value: number,
  cleanup: (fn: () => void) => void
) {
  const before = pronunciationConfig[name]
  pronunciationConfig[name] = value
  cleanup(() => {
    pronunciationConfig[name] = before
  })
}

const body = (response: { body(): unknown }) => response.body() as any

test.group('API da nota de pronúncia', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => {
      app.container.restore(Clock)
      app.container.restore(PronunciationProviders)
    }
  })

  test('com os provedores de verdade, o container monta o serviço (sem 500)', async ({
    client,
    assert,
  }) => {
    // sem troca: o .env.test não tem AZURE_SPEECH_KEY, então não há nota
    const ana = await createUser('ana@prosa.test')

    const settings = await client.get('/speech/settings').loginAs(ana)
    const response = await pronounce(client, ana, 'hello')

    settings.assertStatus(200)
    assert.isFalse(body(settings).data.pronunciation)
    response.assertStatus(503)
    assert.equal(body(response).code, 'nao_configurado')
  })

  test('exige login', async ({ client }) => {
    const response = await pronounce(client, null, 'hello')
    response.assertStatus(401)
  })

  test('dá a nota de cada palavra, no lugar dela no texto, sem guardar nada além do registro', async ({
    client,
    assert,
  }) => {
    const [azure] = useProviders(
      new FakePronunciationProvider('azure', {
        grade: (word) =>
          word === 'three'
            ? {
                score: 76,
                sounds: [
                  { sound: 'θ', score: 9 },
                  { sound: 'ɹ', score: 28 },
                  { sound: 'i', score: 89 },
                ],
              }
            : { score: 97 },
      })
    )
    const ana = await createUser('ana@prosa.test')

    const response = await pronounce(client, ana, 'I have three brothers.', { durationMs: 2500 })

    response.assertStatus(200)
    const view = body(response).data
    assert.equal(view.text, 'I have three brothers.')
    assert.equal(view.provider, 'azure')
    assert.deepEqual(
      view.words.map((word: any) => [word.word, word.start, word.level]),
      [
        ['I', 0, 'bem'],
        ['have', 2, 'bem'],
        ['three', 7, 'treinar'],
        ['brothers', 13, 'bem'],
      ]
    )
    // o som que pesou, com o nome e a dica do adapter do inglês
    const three = view.words[2]
    assert.equal(three.sound.sound, 'θ')
    assert.equal(three.sound.label, 'th')
    assert.match(three.sound.tip, /entre os dentes/)
    assert.deepEqual([three.offsetMs, three.durationMs], [600, 300])

    // o provedor recebeu o WAV, o texto falado e o locale do adapter
    assert.equal(azure!.calls[0]!.locale, 'en-US')
    assert.equal(azure!.calls[0]!.sampleRate, 16_000)
    assert.equal(azure!.calls[0]!.text, 'I have three brothers.')

    // fica só o registro, com a chave do app; nada de tentativa nem data
    const rows = await PronunciationAssessment.query()
    assert.deepEqual(
      rows.map((row) => [row.userId, row.provider, row.keyOwner, row.durationMs]),
      [[ana.id, 'azure', 'app', 2500]]
    )
    assert.lengthOf(await Attempt.query(), 0)
  })

  test('o limite do dia vale para cada usuário: o gasto de A não bloqueia B', async ({
    client,
    assert,
    cleanup,
  }) => {
    useProviders(new FakePronunciationProvider('azure'))
    setLimit('userDailySeconds', 2, cleanup)
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')

    const first = await pronounce(client, ana, 'one')
    const second = await pronounce(client, ana, 'two')
    const settings = await client.get('/speech/settings').loginAs(ana)
    // o gasto da Ana não conta para a Bia
    const otherSettings = await client.get('/speech/settings').loginAs(bia)
    const other = await pronounce(client, bia, 'three')

    first.assertStatus(200)
    second.assertStatus(429)
    assert.equal(body(second).code, 'limite_usuario')
    assert.isFalse(body(settings).data.pronunciation)
    other.assertStatus(200)
    assert.isTrue(body(otherSettings).data.pronunciation)
  })

  test('o teto do mês soma todos os usuários', async ({ client, assert, cleanup }) => {
    useProviders(new FakePronunciationProvider('azure'))
    setLimit('monthlySeconds', 3, cleanup)
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')

    const first = await pronounce(client, ana, 'one')
    const second = await pronounce(client, bia, 'two')

    first.assertStatus(200)
    second.assertStatus(429)
    assert.equal(body(second).code, 'teto_mensal')
  })

  test('provedor fora do ar ou sem cota: 503, e nada fica registrado', async ({
    client,
    assert,
  }) => {
    useProviders(new FakePronunciationProvider('azure', { fail: () => 'sem_credito' }))
    const ana = await createUser('ana@prosa.test')

    const response = await pronounce(client, ana, 'hello')

    response.assertStatus(503)
    assert.equal(body(response).code, 'sem_credito')
    assert.lengthOf(await PronunciationAssessment.query(), 0)
  })

  test('aceita só WAV PCM mono a 16 kHz, e valida o texto e a duração', async ({
    client,
    assert,
  }) => {
    const [azure] = useProviders(new FakePronunciationProvider('azure'))
    const ana = await createUser('ana@prosa.test')

    const webm = await pronounce(client, ana, 'hi', {}, fakeWebm('hi'))
    const rate = await pronounce(client, ana, 'hi', {}, fakeWav(500, 44_100))
    const empty = await pronounce(client, ana, '   ')
    const tooLong = await pronounce(client, ana, 'hi', { durationMs: 120_000 })

    webm.assertStatus(422)
    rate.assertStatus(422)
    empty.assertStatus(422)
    tooLong.assertStatus(422)
    assert.lengthOf(azure!.calls, 0)
  })
})
