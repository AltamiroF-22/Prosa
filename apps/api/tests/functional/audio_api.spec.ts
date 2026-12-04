import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import type { LanguageCode } from '@prosa/shared'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import audioConfig from '#config/audio'
import AudioClip from '#models/audio_clip'
import AudioGeneration from '#models/audio_generation'
import UserApiKey from '#models/user_api_key'
import UserVoice from '#models/user_voice'
import Clock, { FixedClock } from '#services/clock'
import TtsProviders from '#services/audio/tts_providers'
import FakeTtsProvider from '#tests/fakes/fake_tts_provider'
import { createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000

type Client = ApiClient

/** Troca os provedores de voz pelos simulados, na ordem dada. */
function useProviders(...providers: FakeTtsProvider[]) {
  app.container.swap(TtsProviders, () => TtsProviders.with(providers))
  return providers
}

/** Muda um limite de config/audio.ts só durante o teste. */
function setLimit(
  name: 'userDailyChars' | 'monthlyChars',
  value: number,
  cleanup: (fn: () => void) => void
) {
  const before = audioConfig[name]
  audioConfig[name] = value
  cleanup(() => {
    audioConfig[name] = before
  })
}

function getAudio(
  client: Client,
  user: Awaited<ReturnType<typeof createUser>>,
  text: string,
  language: LanguageCode = 'en'
) {
  return client.get('/audio').qs({ text, language }).loginAs(user)
}

/** Pede o áudio e confere que veio. */
async function expectAudio(
  client: Client,
  user: Awaited<ReturnType<typeof createUser>>,
  text: string
) {
  const response = await getAudio(client, user, text)
  response.assertStatus(200)
  return response
}

/** Um campo da primeira linha da tabela. */
async function firstValue<
  M extends typeof AudioClip | typeof AudioGeneration,
  K extends keyof InstanceType<M>,
>(model: M, key: K) {
  const row = (await model.query().firstOrFail()) as InstanceType<M>
  return row[key]
}

const body = (response: { body(): unknown }) => response.body() as any

test.group('API de áudio', (group) => {
  let clock: FixedClock
  let disk: ReturnType<typeof drive.fake>

  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    clock = new FixedClock(NOON)
    app.container.swap(Clock, () => clock)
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
    // Bug encontrado no navegador: o container não conseguia criar o
    // TtsProviders (construtor com parâmetro) e todo GET /audio dava 500.
    // Aqui não há troca de provedores; sem vozes escolhidas, a resposta
    // esperada é nao_configurado, sem chamar a ElevenLabs.
    const ana = await createUser('ana@prosa.test')

    const response = await getAudio(client, ana, 'hello')
    const settings = await client.get('/audio/settings').loginAs(ana)

    response.assertStatus(503)
    assert.equal(body(response).code, 'nao_configurado')
    settings.assertStatus(200)
  })

  test('tudo exige login', async ({ client }) => {
    const audio = await client.get('/audio').qs({ text: 'hi', language: 'en' })
    const settings = await client.get('/audio/settings')
    const key = await client.put('/audio/keys/elevenlabs').json({ apiKey: 'sk_12345678' })

    audio.assertStatus(401)
    settings.assertStatus(401)
    key.assertStatus(401)
  })

  test('valida o texto, o idioma e o tamanho', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(new FakeTtsProvider('a'))

    const empty = await client.get('/audio').qs({ text: '  ', language: 'en' }).loginAs(ana)
    const language = await client
      .get('/audio')
      .qs({ text: 'hi', language: 'xx' } as never)
      .loginAs(ana)
    const long = await getAudio(client, ana, 'a'.repeat(audioConfig.maxTextChars + 1))

    empty.assertStatus(422)
    language.assertStatus(422)
    long.assertStatus(422)
  })

  test('gera com o provedor, salva o arquivo e registra o gasto', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a', { usdPer1kChars: 0.5 }))

    const response = await getAudio(client, ana, '  I like tea.  ')

    response.assertStatus(200)
    const clip = body(response).data
    assert.isFalse(clip.cached)
    assert.equal(clip.provider, 'a')
    assert.isString(clip.url)
    // o texto entra sem os espaços das pontas
    assert.equal(provider.calls[0].text, 'I like tea.')
    assert.equal(provider.calls[0].apiKey, 'chave-do-app')

    const saved = await AudioClip.query().firstOrFail()
    assert.equal(saved.userId, ana.id)
    assert.equal(saved.text, 'I like tea.')
    assert.match(saved.path, new RegExp(`^audio/${ana.id}/[0-9a-f-]{36}\\.mp3$`))
    disk.assertExists(saved.path)

    const generation = await AudioGeneration.query().firstOrFail()
    assert.equal(generation.userId, ana.id)
    assert.equal(generation.provider, 'a')
    assert.equal(generation.keyOwner, 'app')
    assert.equal(generation.chars, 11)
    assert.equal(Number(generation.costUsd), 0.0055)
    assert.equal(generation.audioClipId, saved.id)
    assert.equal(generation.createdAt.toISO(), new Date(NOON).toISOString().replace('Z', '+00:00'))
  })

  // O navegador (ofetch) manda a vírgula sem codificar. O qs do Adonis vem
  // com `comma: true`, que transformava "a, b" numa lista: o texto era
  // recusado (422) e o "Ouvir tudo" caía para a voz do navegador.
  test('texto com vírgula na query chega inteiro', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))

    const response = await client
      .get('/audio?text=From+the+start,+each+generation,+slowly.&language=en')
      .loginAs(ana)

    response.assertStatus(200)
    assert.equal(provider.calls[0].text, 'From the start, each generation, slowly.')
  })

  test('cache: o mesmo texto pedido duas vezes chama o provedor uma vez', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))

    const first = await getAudio(client, ana, '我们去北京。', 'zh')
    const second = await getAudio(client, ana, '我们去北京。', 'zh')

    first.assertStatus(200)
    second.assertStatus(200)
    assert.isTrue(body(second).data.cached)
    assert.lengthOf(provider.calls, 1)
    assert.equal(
      await AudioGeneration.query()
        .count('* as n')
        .first()
        .then((r) => Number(r!.$extras.n)),
      1
    )
  })

  test('cache: pedidos iguais ao mesmo tempo esperam a mesma geração', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))

    const responses = await Promise.all([1, 2, 3].map(() => getAudio(client, ana, 'Same time.')))

    for (const response of responses) response.assertStatus(200)
    assert.lengthOf(provider.calls, 1)
  })

  test('outra voz é outro arquivo', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))

    await getAudio(client, ana, 'hello')
    await getAudio(client, ana, 'hello')
    assert.lengthOf(provider.calls, 1)

    await getAudio(client, ana, 'hello', 'zh')
    assert.lengthOf(provider.calls, 2)

    // a amostra de uma voz (Configurações): só aquela voz, em outro arquivo
    const sample = await client
      .get('/audio')
      .qs({ text: 'hello', language: 'en', provider: 'a', voiceId: 'outra-voz' })
      .loginAs(ana)
    sample.assertStatus(200)
    assert.isFalse(body(sample).data.cached)
    assert.equal(provider.calls[2].voiceId, 'outra-voz')

    // provider sem voiceId não vale
    const half = await client
      .get('/audio')
      .qs({ text: 'hello', language: 'en', provider: 'a' })
      .loginAs(ana)
    half.assertStatus(422)
  })

  test('ordem: cada falha do primeiro provedor passa para o segundo', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [first, second] = useProviders(new FakeTtsProvider('a'), new FakeTtsProvider('b'))

    for (const code of [
      'sem_credito',
      'limite_provedor',
      'provedor_fora',
      'chave_invalida',
    ] as const) {
      first.fail = () => code
      const response = await getAudio(client, ana, `texto ${code}`)

      response.assertStatus(200)
      assert.equal(body(response).data.provider, 'b', code)
    }
    assert.lengthOf(second.calls, 4)
  })

  test('ordem: todos falham, responde o motivo e cada tentativa', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(
      new FakeTtsProvider('a', { fail: () => 'sem_credito' }),
      new FakeTtsProvider('b', { fail: () => 'provedor_fora' })
    )

    const response = await getAudio(client, ana, 'nothing works')

    response.assertStatus(503)
    assert.deepEqual(body(response), {
      code: 'sem_credito',
      message: 'A chave de voz está sem crédito.',
      attempts: [
        { provider: 'a', code: 'sem_credito' },
        { provider: 'b', code: 'provedor_fora' },
      ],
    })
    assert.equal(
      await AudioClip.query()
        .count('* as n')
        .first()
        .then((r) => Number(r!.$extras.n)),
      0
    )
  })

  test('sem voz para o idioma, ou sem chave nenhuma: nao_configurado', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(new FakeTtsProvider('a', { voices: { en: [], zh: [] } }))

    const noVoice = await getAudio(client, ana, 'hello')
    noVoice.assertStatus(503)
    assert.equal(body(noVoice).code, 'nao_configurado')

    useProviders(new FakeTtsProvider('a', { appKey: null }))
    const noKey = await getAudio(client, ana, 'hello')
    noKey.assertStatus(503)
    assert.deepEqual(body(noKey).attempts, [{ provider: 'a', code: 'nao_configurado' }])
  })

  test('voz indisponível na conta: tenta a próxima voz com a mesma chave', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(
      new FakeTtsProvider('a', {
        voices: { en: ['biblioteca', 'padrao'] },
        fail: (request) => (request.voiceId === 'biblioteca' ? 'voz_indisponivel' : null),
      })
    )

    const response = await getAudio(client, ana, 'hello')

    response.assertStatus(200)
    assert.deepEqual(
      provider.calls.map((call) => call.voiceId),
      ['biblioteca', 'padrao']
    )
    assert.equal(await firstValue(AudioClip, 'voiceId'), 'padrao')

    // de novo: acha no cache, pela voz que serviu
    const again = await getAudio(client, ana, 'hello')
    assert.isTrue(body(again).data.cached)
    assert.lengthOf(provider.calls, 2)
  })

  test('BYOK: usa a chave do usuário antes da do app, sem limite', async ({
    client,
    assert,
    cleanup,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    setLimit('userDailyChars', 3, cleanup)

    const saved = await client.put('/audio/keys/a').json({ apiKey: 'sk_da_ana_1234' }).loginAs(ana)
    saved.assertStatus(200)

    const response = await getAudio(client, ana, 'longer than the app limit')

    response.assertStatus(200)
    assert.equal(provider.calls[0].apiKey, 'sk_da_ana_1234')
    assert.equal(await firstValue(AudioGeneration, 'keyOwner'), 'user')
  })

  test('BYOK: a chave do usuário sem crédito cai para a do app', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(
      new FakeTtsProvider('a', {
        fail: (request) => (request.apiKey === 'sk_da_ana_1234' ? 'sem_credito' : null),
      })
    )
    await client.put('/audio/keys/a').json({ apiKey: 'sk_da_ana_1234' }).loginAs(ana)

    const response = await getAudio(client, ana, 'hello')

    response.assertStatus(200)
    assert.deepEqual(
      provider.calls.map((call) => call.apiKey),
      ['sk_da_ana_1234', 'chave-do-app']
    )
    assert.equal(await firstValue(AudioGeneration, 'keyOwner'), 'app')
  })

  test('limite do usuário: a chave do app para no limite do dia', async ({
    client,
    assert,
    cleanup,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    setLimit('userDailyChars', 10, cleanup)

    await expectAudio(client, ana, 'eight ch')
    const blocked = await getAudio(client, ana, 'more ch')

    blocked.assertStatus(429)
    assert.equal(body(blocked).code, 'limite_usuario')
    assert.lengthOf(provider.calls, 1)

    // o que já foi gerado não conta: continua tocando
    await expectAudio(client, ana, 'eight ch')

    // o dia de estudo virou: libera de novo
    clock.advance(DAY_MS)
    await expectAudio(client, ana, 'more ch')
    assert.lengthOf(provider.calls, 2)
  })

  test('teto do mês: soma todos os usuários, e vira com o mês', async ({
    client,
    assert,
    cleanup,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    setLimit('monthlyChars', 10, cleanup)

    await expectAudio(client, ana, 'eight ch')
    const blocked = await getAudio(client, bia, 'more ch')

    blocked.assertStatus(429)
    assert.equal(body(blocked).code, 'teto_mensal')
    assert.lengthOf(provider.calls, 1)

    clock.set(new Date('2026-04-01T12:00:00Z'))
    await expectAudio(client, bia, 'more ch')
  })

  test('usuário B não enxerga nem usa o áudio nem a chave do usuário A', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    await client.put('/audio/keys/a').json({ apiKey: 'sk_da_ana_1234' }).loginAs(ana)

    await getAudio(client, ana, 'private sentence')
    const fromBia = await getAudio(client, bia, 'private sentence')

    fromBia.assertStatus(200)
    // não reaproveita o arquivo da Ana: gera o dela, com a chave do app
    assert.isFalse(body(fromBia).data.cached)
    assert.deepEqual(
      provider.calls.map((call) => call.apiKey),
      ['sk_da_ana_1234', 'chave-do-app']
    )
    assert.notEqual(
      body(fromBia).data.url,
      body(await getAudio(client, ana, 'private sentence')).data.url
    )

    // não vê a chave da Ana, e não apaga a chave dela
    const settings = await client.get('/audio/settings').loginAs(bia)
    assert.isFalse(body(settings).data.elevenlabs.hasKey)
    await client.delete('/audio/keys/a').loginAs(bia)
    assert.lengthOf(await UserApiKey.query().where('user_id', ana.id), 1)
  })

  test('chave do usuário: confere, guarda cifrada e só mostra o final', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(
      new FakeTtsProvider('elevenlabs', { invalidKeys: ['sk_errada_0000'] }),
      new FakeTtsProvider('b')
    )

    const wrong = await client
      .put('/audio/keys/elevenlabs')
      .json({ apiKey: 'sk_errada_0000' })
      .loginAs(ana)
    wrong.assertStatus(422)
    wrong.assertBodyContains({ errors: [{ field: 'apiKey' }] })

    const unknown = await client
      .put('/audio/keys/outro')
      .json({ apiKey: 'sk_qualquer_1' })
      .loginAs(ana)
    unknown.assertStatus(422)

    const saved = await client
      .put('/audio/keys/elevenlabs')
      .json({ apiKey: ' sk_certa_9876 ' })
      .loginAs(ana)
    saved.assertStatus(200)
    assert.deepInclude(body(saved).data.elevenlabs, { hasKey: true, last4: '9876' })
    assert.notInclude(JSON.stringify(body(saved)), 'sk_certa')

    const row = await UserApiKey.query().firstOrFail()
    assert.notInclude(row.apiKeyEncrypted, 'sk_certa')

    const removed = await client.delete('/audio/keys/elevenlabs').loginAs(ana)
    assert.isFalse(body(removed).data.elevenlabs.hasKey)
  })

  test('settings mostra o gasto do dia com a chave do app', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(new FakeTtsProvider('a'))

    await getAudio(client, ana, 'hello')
    const response = await client.get('/audio/settings').loginAs(ana)

    response.assertStatus(200)
    assert.deepInclude(body(response).data, {
      appKeyAvailable: true,
      appKeyUsedToday: 5,
      appKeyDailyLimit: audioConfig.userDailyChars,
      maxTextChars: audioConfig.maxTextChars,
    })
  })
})

test.group('API de áudio: a voz escolhida', (group) => {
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

  function chooseVoice(
    client: Client,
    user: Awaited<ReturnType<typeof createUser>>,
    voiceId: string,
    language: LanguageCode = 'zh'
  ) {
    return client.put(`/audio/voices/${language}`).json({ voiceId }).loginAs(user)
  }

  test('tudo exige login', async ({ client }) => {
    const list = await client.get('/audio/voices').qs({ language: 'zh' })
    const save = await client.put('/audio/voices/zh').json({ voiceId: 'nativa-1' })
    const remove = await client.delete('/audio/voices/zh')

    list.assertStatus(401)
    save.assertStatus(401)
    remove.assertStatus(401)
  })

  test('com os provedores de verdade e sem chave: lista vazia, sem 500', async ({
    client,
    assert,
  }) => {
    // sem troca do container: o .env.test não tem ELEVENLABS_API_KEY
    const ana = await createUser('ana@prosa.test')

    const response = await client.get('/audio/voices').qs({ language: 'zh' }).loginAs(ana)

    response.assertStatus(200)
    assert.deepInclude(body(response).data, {
      provider: 'elevenlabs',
      keyOwner: null,
      voices: [],
      selected: null,
      error: 'nao_configurado',
    })
    assert.isString(body(response).data.defaultVoiceId)
  })

  test('lista as vozes da conta da chave em uso: a do usuário antes da do app', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(
      new FakeTtsProvider('a', {
        account: (apiKey) => [
          { id: `voz-${apiKey}`, name: 'Mei', gender: 'female', accent: null, fit: 'nativa' },
        ],
      })
    )

    const fromApp = await client.get('/audio/voices').qs({ language: 'zh' }).loginAs(ana)
    assert.deepInclude(body(fromApp).data, {
      language: 'zh',
      provider: 'a',
      keyOwner: 'app',
      selected: null,
      defaultVoiceId: 'a-voz-zh',
      error: null,
    })
    assert.equal(body(fromApp).data.voices[0].id, 'voz-chave-do-app')

    await client.put('/audio/keys/a').json({ apiKey: 'sk_da_ana_1234' }).loginAs(ana)
    const fromUser = await client.get('/audio/voices').qs({ language: 'zh' }).loginAs(ana)
    assert.equal(body(fromUser).data.keyOwner, 'user')
    assert.equal(body(fromUser).data.voices[0].id, 'voz-sk_da_ana_1234')
    assert.deepEqual(provider.listed, ['chave-do-app', 'sk_da_ana_1234'])
  })

  test('a chave recusada ou o provedor fora: a lista vem vazia, com o motivo', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(new FakeTtsProvider('a', { fail: () => 'chave_invalida' }))

    const list = await client.get('/audio/voices').qs({ language: 'zh' }).loginAs(ana)
    const save = await chooseVoice(client, ana, 'nativa-1')

    list.assertStatus(200)
    assert.deepInclude(body(list).data, { voices: [], error: 'chave_invalida' })
    save.assertStatus(503)
    assert.equal(body(save).code, 'chave_invalida')
  })

  test('escolhe só uma voz da lista, e cada idioma tem a sua', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    useProviders(new FakeTtsProvider('a'))

    const unknown = await chooseVoice(client, ana, 'nao-existe')
    unknown.assertStatus(422)
    unknown.assertBodyContains({ errors: [{ field: 'voiceId' }] })

    const language = await client.put('/audio/voices/xx').json({ voiceId: 'nativa-1' }).loginAs(ana)
    language.assertStatus(422)

    const saved = await chooseVoice(client, ana, 'nativa-1')
    saved.assertStatus(200)
    assert.deepEqual(body(saved).data.selected, { id: 'nativa-1', name: 'Mei' })

    // trocar não duplica
    await chooseVoice(client, ana, 'outra-1')
    const zh = await client.get('/audio/voices').qs({ language: 'zh' }).loginAs(ana)
    const en = await client.get('/audio/voices').qs({ language: 'en' }).loginAs(ana)
    assert.deepEqual(body(zh).data.selected, { id: 'outra-1', name: 'Sarah' })
    assert.isNull(body(en).data.selected)
    assert.lengthOf(await UserVoice.all(), 1)

    const removed = await client.delete('/audio/voices/zh').loginAs(ana)
    removed.assertStatus(200)
    assert.isNull(body(removed).data.selected)
    assert.lengthOf(await UserVoice.all(), 0)
  })

  test('o áudio sai na voz escolhida, mesmo com o da voz padrão já salvo', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))

    await getAudio(client, ana, '你好', 'zh')
    assert.equal(provider.calls[0].voiceId, 'a-voz-zh')

    await chooseVoice(client, ana, 'nativa-1')
    const chosen = await getAudio(client, ana, '你好', 'zh')
    chosen.assertStatus(200)
    assert.isFalse(body(chosen).data.cached)
    assert.equal(provider.calls[1].voiceId, 'nativa-1')

    // e daí em diante, o arquivo da voz escolhida
    const again = await getAudio(client, ana, '你好', 'zh')
    assert.isTrue(body(again).data.cached)
    assert.lengthOf(provider.calls, 2)

    // de volta à padrão: o arquivo antigo serve de novo
    await client.delete('/audio/voices/zh').loginAs(ana)
    const back = await getAudio(client, ana, '你好', 'zh')
    assert.isTrue(body(back).data.cached)
    assert.lengthOf(provider.calls, 2)
  })

  test('a voz escolhida não serve com a chave: cai para a voz padrão', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [provider] = useProviders(
      new FakeTtsProvider('a', {
        fail: (request) => (request.voiceId === 'nativa-1' ? 'voz_indisponivel' : null),
      })
    )
    await chooseVoice(client, ana, 'nativa-1')

    const response = await getAudio(client, ana, '你好', 'zh')

    response.assertStatus(200)
    assert.deepEqual(
      provider.calls.map((call) => call.voiceId),
      ['nativa-1', 'a-voz-zh']
    )
  })

  test('usuário B não enxerga nem altera a voz do usuário A', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const [provider] = useProviders(new FakeTtsProvider('a'))
    await chooseVoice(client, ana, 'nativa-1')

    const fromBia = await client.get('/audio/voices').qs({ language: 'zh' }).loginAs(bia)
    assert.isNull(body(fromBia).data.selected)

    // o áudio da Bia sai na voz padrão
    await getAudio(client, bia, '你好', 'zh')
    assert.equal(provider.calls[0].voiceId, 'a-voz-zh')

    // apagar a escolha da Bia não apaga a da Ana
    await client.delete('/audio/voices/zh').loginAs(bia)
    const fromAna = await client.get('/audio/voices').qs({ language: 'zh' }).loginAs(ana)
    assert.deepEqual(body(fromAna).data.selected, { id: 'nativa-1', name: 'Mei' })
  })
})
