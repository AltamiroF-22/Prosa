import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import aiConfig from '#config/ai'
import AiCall from '#models/ai_call'
import Lexeme from '#models/lexeme'
import Occurrence from '#models/occurrence'
import Sense from '#models/sense'
import type User from '#models/user'
import UserApiKey from '#models/user_api_key'
import Ai from '#services/ai/ai'
import SenseAnalysisService from '#services/ai/sense_analysis_service'
import Clock, { FixedClock } from '#services/clock'
import TtsProviders from '#services/audio/tts_providers'
import FakeAiProvider from '#tests/fakes/fake_ai_provider'
import FakeTtsProvider from '#tests/fakes/fake_tts_provider'
import { createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

/** Dois provedores falsos: "claude" (o primeiro, padrão do app) e "gpt". */
function useAis() {
  const claude = new FakeAiProvider().named('claude', 'Claude (Anthropic)')
  const gpt = new FakeAiProvider().named('gpt', 'ChatGPT (OpenAI)')
  app.container.swap(Ai, () => Ai.with(claude, gpt))
  return { claude, gpt }
}

function saveKey(client: ApiClient, user: User, provider: string, apiKey: string) {
  return client.put(`/ai/keys/${provider}`).json({ apiKey }).loginAs(user)
}

/** Cola um texto, marca "like" e roda a análise (a fila fica desligada nos testes). */
async function markAndAnalyze(client: ApiClient, user: User, body = 'I like it.') {
  const pasted = await client
    .post('/sources')
    .json({ language: 'en', title: 'Texto', kind: 'texto', body })
    .loginAs(user)
  pasted.assertStatus(201)
  const textId = data(pasted).textId as number
  const at = body.indexOf('like')
  const marked = await client
    .post(`/texts/${textId}/marks`)
    .json({ charStart: at, charEnd: at + 4 })
    .loginAs(user)
  marked.assertStatus(201)

  const service = await app.container.make(SenseAnalysisService)
  await service.analyzeText(user, textId)
  return Occurrence.findOrFail(data(marked).occurrence.id)
}

test.group('IA do usuário: escolha e chaves (BYOK)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => {
      app.container.restore(Clock)
      app.container.restore(Ai)
      app.container.restore(TtsProviders)
    }
  })

  group.each.setup(async () => {
    const lexeme = await Lexeme.create({
      language: 'en',
      term: 'like',
      sense: '',
      kind: 'word',
      level: null,
      frequencyRank: null,
      ownerUserId: null,
    })
    await Sense.create({
      lexemeId: lexeme.id,
      language: 'en',
      reading: null,
      partOfSpeech: null,
      glossEn: 'find enjoyable',
      glossPt: null,
      source: 'oewn',
      sourceRef: 'like-0',
      position: 0,
      ownerUserId: null,
    })
  })

  test('tudo exige login', async ({ client }) => {
    const settings = await client.get('/ai/settings')
    const choose = await client.put('/ai/provider').json({ provider: 'openai' })
    const save = await client.put('/ai/keys/openai').json({ apiKey: 'sk_12345678' })
    const remove = await client.delete('/ai/keys/openai')

    settings.assertStatus(401)
    choose.assertStatus(401)
    save.assertStatus(401)
    remove.assertStatus(401)
  })

  test('com os provedores de verdade e sem chave: Claude e ChatGPT, sem IA ativa', async ({
    client,
    assert,
  }) => {
    // sem troca do container: o .env.test não tem chave de IA
    const ana = await createUser('ana@prosa.test')

    const response = await client.get('/ai/settings').loginAs(ana)

    response.assertStatus(200)
    const settings = data(response)
    assert.equal(settings.provider, 'anthropic')
    assert.deepEqual(
      settings.providers.map((provider: { name: string }) => provider.name),
      ['anthropic', 'openai']
    )
    assert.isNull(settings.active)
    assert.equal(settings.appKeyDailyLimitUsd, aiConfig.userDailyUsd)
  })

  test('escolhe a IA; só aceita uma das do app', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    useAis()

    const before = await client.get('/ai/settings').loginAs(ana)
    assert.equal(data(before).provider, 'claude')

    const unknown = await client.put('/ai/provider').json({ provider: 'outra' }).loginAs(ana)
    unknown.assertStatus(422)

    const chosen = await client.put('/ai/provider').json({ provider: 'gpt' }).loginAs(ana)
    chosen.assertStatus(200)
    assert.equal(data(chosen).provider, 'gpt')
    // sem chave própria: responde a chave do app da IA escolhida
    assert.deepEqual(data(chosen).active, { provider: 'gpt', keyOwner: 'app' })
  })

  test('chave: confere, guarda cifrada e só mostra o final', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const { gpt } = useAis()
    gpt.invalidKeys = ['sk_errada_0000']

    const wrong = await saveKey(client, ana, 'gpt', 'sk_errada_0000')
    wrong.assertStatus(422)
    wrong.assertBodyContains({ errors: [{ field: 'apiKey' }] })

    const unknown = await saveKey(client, ana, 'outra', 'sk_qualquer_1')
    unknown.assertStatus(422)

    const saved = await saveKey(client, ana, 'gpt', ' sk-proj-certa-9876 ')
    saved.assertStatus(200)
    const gptView = data(saved).providers.find((p: { name: string }) => p.name === 'gpt')
    assert.deepInclude(gptView.key, { hasKey: true, last4: '9876' })
    assert.notInclude(JSON.stringify(data(saved)), 'sk-proj-certa')
    const row = await UserApiKey.query().firstOrFail()
    assert.notInclude(row.apiKeyEncrypted, 'sk-proj-certa')
    assert.equal(row.provider, 'gpt')

    const removed = await client.delete('/ai/keys/gpt').loginAs(ana)
    const after = data(removed).providers.find((p: { name: string }) => p.name === 'gpt')
    assert.isFalse(after.key.hasKey)
  })

  test('a análise usa a chave do usuário da IA escolhida, sem limite do app', async ({
    client,
    assert,
    cleanup,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { claude, gpt } = useAis()
    const before = aiConfig.userDailyUsd
    aiConfig.userDailyUsd = 0
    cleanup(() => {
      aiConfig.userDailyUsd = before
    })

    await saveKey(client, ana, 'claude', 'sk-ant-da-ana-1')
    await saveKey(client, ana, 'gpt', 'sk-gpt-da-ana-2')
    await client.put('/ai/provider').json({ provider: 'gpt' }).loginAs(ana)

    const occurrence = await markAndAnalyze(client, ana)

    assert.equal(occurrence.status, 'resolvida')
    assert.lengthOf(claude.calls, 0)
    assert.deepEqual(
      gpt.calls.map((call) => call.apiKey),
      ['sk-gpt-da-ana-2']
    )
    const [call] = await AiCall.all()
    assert.equal(call.provider, 'gpt')
    assert.equal(call.keyOwner, 'user')
  })

  test('a chave do usuário falha: passa para a próxima, e por fim para a do app', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { claude, gpt } = useAis()
    gpt.fail = (apiKey) => (apiKey === 'sk-gpt-da-ana-2' ? 'sem_credito' : null)
    claude.fail = (apiKey) => (apiKey === 'sk-ant-da-ana-1' ? 'chave_invalida' : null)
    await saveKey(client, ana, 'claude', 'sk-ant-da-ana-1')
    await saveKey(client, ana, 'gpt', 'sk-gpt-da-ana-2')
    await client.put('/ai/provider').json({ provider: 'gpt' }).loginAs(ana)

    const occurrence = await markAndAnalyze(client, ana)

    assert.equal(occurrence.status, 'resolvida')
    // as do usuário (a escolhida primeiro) e depois a do app da escolhida
    assert.deepEqual(
      [...gpt.calls, ...claude.calls].map((call) => call.apiKey).sort(),
      ['chave-do-app', 'sk-ant-da-ana-1', 'sk-gpt-da-ana-2'].sort()
    )
    assert.equal(gpt.calls[0].apiKey, 'sk-gpt-da-ana-2')
    assert.equal(gpt.calls[1].apiKey, 'chave-do-app')
    const calls = await AiCall.query().orderBy('id')
    assert.deepEqual(
      calls.map((call) => [call.provider, call.keyOwner, call.status]),
      [
        ['gpt', 'user', 'erro'],
        ['claude', 'user', 'erro'],
        ['gpt', 'app', 'ok'],
      ]
    )
  })

  test('limite de gasto: conta só a chave do app', async ({ client, assert, cleanup }) => {
    const ana = await createUser('ana@prosa.test')
    const { claude } = useAis()
    // cada chamada falsa custa US$ 0,004
    const before = aiConfig.userDailyUsd
    aiConfig.userDailyUsd = 0.004
    cleanup(() => {
      aiConfig.userDailyUsd = before
    })

    // com a chave do app: a primeira passa, a segunda para no limite
    await markAndAnalyze(client, ana, 'I like it.')
    const blocked = await markAndAnalyze(client, ana, 'We like it.')
    assert.equal(blocked.status, 'sem_analise')
    assert.lengthOf(claude.calls, 1)

    // com a chave dela, o limite do app não vale
    await saveKey(client, ana, 'claude', 'sk-ant-da-ana-1')
    const own = await markAndAnalyze(client, ana, 'They like it.')
    assert.equal(own.status, 'resolvida')
    assert.equal(claude.calls[1].apiKey, 'sk-ant-da-ana-1')

    const settings = await client.get('/ai/settings').loginAs(ana)
    assert.equal(data(settings).appKeyUsedTodayUsd, 0.004)
    assert.deepEqual(data(settings).active, { provider: 'claude', keyOwner: 'user' })
  })

  test('sem chave do app nem do usuário: marca sem análise, sem chamar a IA', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { claude, gpt } = useAis()
    claude.appKey = null
    gpt.appKey = null

    const occurrence = await markAndAnalyze(client, ana)

    assert.equal(occurrence.status, 'sem_analise')
    assert.lengthOf(claude.calls, 0)
    assert.lengthOf(gpt.calls, 0)
  })

  test('a rota da voz não apaga a chave da IA, nem a da IA apaga a de voz', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    useAis()
    app.container.swap(TtsProviders, () => TtsProviders.with([new FakeTtsProvider('voz')]))
    await saveKey(client, ana, 'claude', 'sk-ant-da-ana-1')
    await client.put('/audio/keys/voz').json({ apiKey: 'sk_voz_da_ana' }).loginAs(ana)

    await client.delete('/audio/keys/claude').loginAs(ana)
    await client.delete('/ai/keys/voz').loginAs(ana)

    const rows = await UserApiKey.query().orderBy('provider')
    assert.deepEqual(
      rows.map((row) => row.provider),
      ['claude', 'voz']
    )
  })

  test('usuário B não enxerga nem altera a IA nem as chaves do usuário A', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const { gpt } = useAis()
    await saveKey(client, ana, 'gpt', 'sk-gpt-da-ana-2')
    await client.put('/ai/provider').json({ provider: 'gpt' }).loginAs(ana)

    const fromBia = data(await client.get('/ai/settings').loginAs(bia))
    assert.equal(fromBia.provider, 'claude')
    assert.isTrue(
      fromBia.providers.every((provider: { key: { hasKey: boolean } }) => !provider.key.hasKey)
    )

    // a análise da Bia não usa a chave da Ana
    await markAndAnalyze(client, bia)
    assert.lengthOf(gpt.calls, 0)

    await client.delete('/ai/keys/gpt').loginAs(bia)
    await client.put('/ai/provider').json({ provider: 'claude' }).loginAs(bia)
    const fromAna = data(await client.get('/ai/settings').loginAs(ana))
    assert.equal(fromAna.provider, 'gpt')
    assert.deepEqual(fromAna.active, { provider: 'gpt', keyOwner: 'user' })
  })
})
