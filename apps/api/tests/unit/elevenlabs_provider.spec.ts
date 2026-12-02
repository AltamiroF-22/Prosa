import { test } from '@japa/runner'
import ElevenLabsProvider, { classifyElevenLabsError } from '#services/audio/elevenlabs_provider'
import { TtsError } from '#services/audio/tts_provider'

/** Um fetch falso: devolve a resposta dada e guarda o pedido. Nada vai para a rede. */
function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return respond()
  }) as typeof fetch
  return { fetcher, calls }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function provider(fetcher: typeof fetch) {
  return new ElevenLabsProvider(
    {
      appKey: null,
      model: 'eleven_multilingual_v2',
      usdPer1kChars: 0.08,
      voices: { en: { f: ['voz-f'], m: ['voz-m'] }, zh: { f: [], m: [] } },
    },
    fetcher
  )
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    if (error instanceof TtsError) return error.code
    throw error
  }
  throw new Error('esperava um TtsError')
}

const request = { text: 'hello', language: 'en' as const, voiceId: 'voz-f', apiKey: 'chave' }

test.group('ElevenLabsProvider', () => {
  test('gera o mp3 com a voz, o modelo e a chave no header', async ({ assert }) => {
    const { fetcher, calls } = fakeFetch(
      () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })
    )

    const result = await provider(fetcher).synthesize(request)

    assert.deepEqual([...result.audio], [1, 2, 3])
    assert.equal(result.contentType, 'audio/mpeg')
    assert.match(calls[0].url, /\/v1\/text-to-speech\/voz-f\?output_format=mp3_/)
    assert.equal((calls[0].init.headers as Record<string, string>)['xi-api-key'], 'chave')
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
      text: 'hello',
      model_id: 'eleven_multilingual_v2',
    })
  })

  test('as vozes vêm da tabela do idioma', ({ assert }) => {
    const elevenlabs = provider(fakeFetch(() => json(200, {})).fetcher)

    assert.deepEqual(elevenlabs.voices('en', 'm'), ['voz-m'])
    assert.deepEqual(elevenlabs.voices('zh', 'f'), [])
  })

  test('sem crédito vem como 401 com quota_exceeded, e não é chave inválida', async ({
    assert,
  }) => {
    const quota = fakeFetch(() => json(401, { detail: { status: 'quota_exceeded', message: '…' } }))
    const wrongKey = fakeFetch(() => json(401, { detail: { status: 'invalid_api_key' } }))

    assert.equal(await failure(provider(quota.fetcher).synthesize(request)), 'sem_credito')
    assert.equal(await failure(provider(wrongKey.fetcher).synthesize(request)), 'chave_invalida')
  })

  test('limite, erro do servidor e falta de rede', async ({ assert }) => {
    const busy = fakeFetch(() => json(429, { detail: { status: 'too_many_concurrent_requests' } }))
    const down = fakeFetch(() => new Response('erro', { status: 502 }))
    const offline = fakeFetch(() => Promise.reject(new TypeError('fetch failed')))

    assert.equal(await failure(provider(busy.fetcher).synthesize(request)), 'limite_provedor')
    assert.equal(await failure(provider(down.fetcher).synthesize(request)), 'provedor_fora')
    assert.equal(await failure(provider(offline.fetcher).synthesize(request)), 'provedor_fora')
  })

  test('voz que não existe na conta: passa para a próxima voz', async ({ assert }) => {
    const missing = fakeFetch(() => json(404, { detail: { status: 'voice_not_found' } }))

    assert.equal(await failure(provider(missing.fetcher).synthesize(request)), 'voz_indisponivel')
    assert.equal(
      classifyElevenLabsError(402, '', 'Library voices need a paid plan'),
      'voz_indisponivel'
    )
    assert.equal(classifyElevenLabsError(402, 'payment_required', ''), 'sem_credito')
  })

  test('checkKey aceita chave com permissão restrita e recusa a chave errada', async ({
    assert,
  }) => {
    const ok = fakeFetch(() => json(200, { tier: 'free' }))
    const restricted = fakeFetch(() => json(401, { detail: { status: 'missing_permissions' } }))
    const wrong = fakeFetch(() => json(401, { detail: { status: 'invalid_api_key' } }))

    await provider(ok.fetcher).checkKey('chave')
    await provider(restricted.fetcher).checkKey('chave')
    assert.equal(await failure(provider(wrong.fetcher).checkKey('chave')), 'chave_invalida')
    assert.match(ok.calls[0].url, /\/v1\/user\/subscription$/)
  })
})
