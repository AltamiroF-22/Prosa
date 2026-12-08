import { test } from '@japa/runner'
import ElevenLabsProvider, {
  charAlignment,
  classifyElevenLabsError,
  voiceOptions,
} from '#services/audio/elevenlabs_provider'
import { TtsError } from '#services/audio/tts_provider'
import { spokenWords } from '#services/audio/text_audio_service'
import { getLanguageAdapter } from '@prosa/shared'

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
      voices: { en: ['voz-f', 'voz-m'], zh: [] },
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

  test('as vozes padrão vêm da tabela do idioma', ({ assert }) => {
    const elevenlabs = provider(fakeFetch(() => json(200, {})).fetcher)

    assert.deepEqual(elevenlabs.defaultVoices('en'), ['voz-f', 'voz-m'])
    assert.deepEqual(elevenlabs.defaultVoices('zh'), [])
  })

  test('lista as vozes da conta: nativas, verificadas e as outras', ({ assert }) => {
    const options = voiceOptions(
      [
        { voice_id: 'pt', name: 'Luna', labels: { language: 'pt' } },
        {
          voice_id: 'sarah',
          name: 'Sarah',
          labels: { language: 'en', accent: 'american', gender: 'female' },
          verified_languages: [
            { language: 'en', accent: 'american' },
            { language: 'zh', accent: 'standard' },
          ],
        },
        {
          voice_id: 'mei',
          name: 'Mei',
          labels: { language: 'zh', accent: 'beijing', gender: 'female' },
        },
        { voice_id: 'sem-rotulo', name: 'Sem rótulo', labels: null, verified_languages: null },
      ],
      'zh'
    )

    assert.deepEqual(options, [
      { id: 'mei', name: 'Mei', gender: 'female', accent: 'beijing', fit: 'nativa' },
      { id: 'sarah', name: 'Sarah', gender: 'female', accent: 'standard', fit: 'verificada' },
      { id: 'pt', name: 'Luna', gender: null, accent: null, fit: 'outra' },
      { id: 'sem-rotulo', name: 'Sem rótulo', gender: null, accent: null, fit: 'outra' },
    ])
  })

  test('listVoices segue as páginas e traduz os erros', async ({ assert }) => {
    let page = 0
    const pages = fakeFetch(() =>
      json(
        200,
        page++ === 0
          ? { voices: [{ voice_id: 'a', name: 'A' }], has_more: true, next_page_token: 'p2' }
          : { voices: [{ voice_id: 'b', name: 'B' }], has_more: false }
      )
    )
    const wrongKey = fakeFetch(() => json(401, { detail: { status: 'invalid_api_key' } }))

    const voices = await provider(pages.fetcher).listVoices('chave', 'en')

    assert.deepEqual(
      voices.map((voice) => voice.id),
      ['a', 'b']
    )
    assert.match(pages.calls[0].url, /\/v2\/voices\?page_size=100$/)
    assert.match(pages.calls[1].url, /next_page_token=p2/)
    assert.equal((pages.calls[0].init.headers as Record<string, string>)['xi-api-key'], 'chave')
    assert.equal(
      await failure(provider(wrongKey.fetcher).listVoices('chave', 'en')),
      'chave_invalida'
    )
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
  test('com o tempo: usa o /with-timestamps, manda o contexto e lê o tempo de cada caractere', async ({
    assert,
  }) => {
    const { fetcher, calls } = fakeFetch(() =>
      json(200, {
        audio_base64: Buffer.from([7, 8, 9]).toString('base64'),
        alignment: {
          characters: ['h', 'i', '!'],
          character_start_times_seconds: [0, 0.1, 0.2],
          character_end_times_seconds: [0.1, 0.2, 0.25],
        },
        normalized_alignment: { characters: [' ', 'h', 'i', '!', ' '] },
      })
    )

    const result = await provider(fetcher).synthesize({
      ...request,
      text: 'hi!',
      timed: true,
      context: { previous: 'Before.', next: 'After.' },
    })

    assert.deepEqual([...result.audio], [7, 8, 9])
    assert.deepEqual(result.alignment, { start: [0, 100, 200], end: [100, 200, 250] })
    assert.include(calls[0].url, '/v1/text-to-speech/voz-f/with-timestamps?output_format=mp3_')
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
      text: 'hi!',
      model_id: 'eleven_multilingual_v2',
      previous_text: 'Before.',
      next_text: 'After.',
    })
  })

  test('com o tempo, sem o áudio no corpo: provedor_fora', async ({ assert }) => {
    const { fetcher } = fakeFetch(() => json(200, { alignment: null }))

    const code = await failure(provider(fetcher).synthesize({ ...request, timed: true }))

    assert.equal(code, 'provedor_fora')
  })

  test('o tempo só vale se corresponde ao texto enviado', ({ assert }) => {
    const times = (characters: string[]) => ({
      characters,
      character_start_times_seconds: characters.map((_, index) => index / 10),
      character_end_times_seconds: characters.map((_, index) => (index + 1) / 10),
    })

    // emoji: um caractere da ElevenLabs, duas unidades de UTF-16
    assert.deepEqual(charAlignment('a😀', times(['a', '😀'])), {
      start: [0, 100, 100],
      end: [100, 200, 200],
    })
    assert.isNull(charAlignment('won’t', times(['w', 'o', 'n', "'", 't'])))
    assert.isNull(charAlignment('hi', null))
    assert.isNull(charAlignment('hi', { ...times(['h', 'i']), character_end_times_seconds: [0.1] }))
  })

  test('o tempo de cada palavra: do primeiro ao último caractere dela, na posição do texto inteiro', ({
    assert,
  }) => {
    const en = getLanguageAdapter('en')
    const text = "Don't stop—ok."
    const alignment = {
      start: [...text].map((_, index) => index * 100),
      end: [...text].map((_, index) => index * 100 + 80),
    }

    assert.deepEqual(spokenWords(en, text, 40, alignment), [
      { start: 40, end: 45, t0: 0, t1: 0.48 },
      { start: 46, end: 50, t0: 0.6, t1: 0.98 },
      { start: 51, end: 53, t0: 1.1, t1: 1.28 },
    ])
    assert.deepEqual(spokenWords(en, text, 0, null), [])
    assert.deepEqual(spokenWords(en, text, 0, { start: [0], end: [1] }), [])
  })
})
