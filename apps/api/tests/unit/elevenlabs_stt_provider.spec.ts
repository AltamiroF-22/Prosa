import { test } from '@japa/runner'
import ElevenLabsSttProvider from '#services/speech/elevenlabs_stt_provider'
import { SttError } from '#services/speech/stt_provider'

const OPTIONS = { appKey: null, model: 'scribe_v2', usdPerMinute: 0.0037 }

const REQUEST = {
  audio: new Uint8Array([1, 2, 3]),
  contentType: 'audio/webm',
  filename: 'fala.webm',
  language: 'en' as const,
  apiKey: 'sk_teste',
}

/** Um fetch falso que devolve `response` e guarda o pedido. */
function fakeFetch(response: Response | (() => never)) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return typeof response === 'function' ? response() : response
  }) as unknown as typeof fetch
  return { calls, fetcher }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error instanceof SttError ? error.code : 'outro'
  }
  return null
}

test.group('ElevenLabsSttProvider', () => {
  test('manda o webm direto, com o modelo, o idioma e a chave', async ({ assert }) => {
    const { calls, fetcher } = fakeFetch(json(200, { text: ' She don’t like coffee. ', words: [] }))
    const provider = new ElevenLabsSttProvider(OPTIONS, fetcher)

    const transcript = await provider.transcribe(REQUEST)

    assert.deepEqual(transcript, { text: 'She don’t like coffee.' })
    assert.equal(calls[0].url, 'https://api.elevenlabs.io/v1/speech-to-text')
    assert.deepEqual(calls[0].init.headers, { 'xi-api-key': 'sk_teste' })
    const form = calls[0].init.body as FormData
    assert.equal(form.get('model_id'), 'scribe_v2')
    assert.equal(form.get('language_code'), 'en')
    assert.equal(form.get('tag_audio_events'), 'false')
    const file = form.get('file') as File
    assert.equal(file.name, 'fala.webm')
    assert.equal(file.type, 'audio/webm')
    assert.equal(file.size, 3)
  })

  test('os erros viram SttError com o código do áudio', async ({ assert }) => {
    const cases: [Response, string][] = [
      [json(401, { detail: { status: 'invalid_api_key' } }), 'chave_invalida'],
      [json(401, { detail: { status: 'quota_exceeded' } }), 'sem_credito'],
      [json(429, { detail: { status: 'too_many_concurrent_requests' } }), 'limite_provedor'],
      [json(500, {}), 'provedor_fora'],
      [json(200, { words: [] }), 'provedor_fora'],
    ]
    for (const [response, code] of cases) {
      const provider = new ElevenLabsSttProvider(OPTIONS, fakeFetch(response).fetcher)
      assert.equal(await codeOf(provider.transcribe(REQUEST)), code)
    }

    const offline = new ElevenLabsSttProvider(
      OPTIONS,
      fakeFetch(() => {
        throw new TypeError('fetch failed')
      }).fetcher
    )
    assert.equal(await codeOf(offline.transcribe(REQUEST)), 'provedor_fora')
  })
})
