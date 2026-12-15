import { test } from '@japa/runner'
import AzurePronunciationProvider from '#services/speech/azure_pronunciation_provider'
import { viewOf, wavSampleRate } from '#services/speech/pronunciation_service'
import { SttError } from '#services/speech/stt_provider'
import { fakeWav } from '#tests/fakes/fake_pronunciation_provider'

const OPTIONS = { appKey: 'chave', region: 'eastus', usdPerMinute: 0.0167 }

const REQUEST = {
  audio: new Uint8Array(fakeWav(100)),
  sampleRate: 16_000,
  text: 'I have three brothers.',
  locale: 'en-US',
  apiKey: 'chave-azure',
}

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

/** A resposta do Azure (REST de áudio curto), como veio no teste da VUL-26. */
const SUCCESS = {
  RecognitionStatus: 'Success',
  NBest: [
    {
      Display: 'I have three brothers.',
      AccuracyScore: 95,
      PronScore: 96.4,
      Words: [
        {
          Word: 'i',
          Offset: 400_000,
          Duration: 1_300_000,
          AccuracyScore: 97,
          Phonemes: [{ Phoneme: 'aɪ', AccuracyScore: 97 }],
        },
        {
          Word: 'three',
          Offset: 3_400_000,
          Duration: 1_700_000,
          AccuracyScore: 82,
          Phonemes: [
            { Phoneme: 'θ', AccuracyScore: 14 },
            { Phoneme: 'ɹ', AccuracyScore: 28 },
            { Phoneme: 'i', AccuracyScore: 100 },
          ],
        },
      ],
    },
  ],
}

test.group('AzurePronunciationProvider', () => {
  test('manda o WAV, o texto falado, o IPA no inglês e a chave', async ({ assert }) => {
    const { calls, fetcher } = fakeFetch(json(200, SUCCESS))
    const provider = new AzurePronunciationProvider(OPTIONS, fetcher)

    const result = await provider.assess(REQUEST)

    assert.lengthOf(calls, 1)
    const { url, init } = calls[0]!
    assert.equal(
      url,
      'https://eastus.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed'
    )
    const headers = init.headers as Record<string, string>
    assert.equal(headers['Ocp-Apim-Subscription-Key'], 'chave-azure')
    assert.equal(headers['Content-Type'], 'audio/wav; codecs=audio/pcm; samplerate=16000')
    const config = JSON.parse(
      Buffer.from(headers['Pronunciation-Assessment']!, 'base64').toString()
    )
    assert.equal(config.ReferenceText, 'I have three brothers.')
    assert.equal(config.Granularity, 'Phoneme')
    assert.equal(config.PhonemeAlphabet, 'IPA')
    assert.notProperty(config, 'EnableMiscue')

    assert.equal(result.score, 96)
    assert.deepEqual(result.words[1], {
      word: 'three',
      score: 82,
      offsetMs: 340,
      durationMs: 170,
      sounds: [
        { sound: 'θ', score: 14 },
        { sound: 'ɹ', score: 28 },
        { sound: 'i', score: 100 },
      ],
    })
  })

  test('no mandarim não pede IPA (vem a sílaba com o tom)', async ({ assert }) => {
    const { calls, fetcher } = fakeFetch(json(200, SUCCESS))
    await new AzurePronunciationProvider(OPTIONS, fetcher).assess({
      ...REQUEST,
      text: '我想去北京',
      locale: 'zh-CN',
    })
    const headers = calls[0]!.init.headers as Record<string, string>
    const config = JSON.parse(
      Buffer.from(headers['Pronunciation-Assessment']!, 'base64').toString()
    )
    assert.notProperty(config, 'PhonemeAlphabet')
    assert.include(calls[0]!.url, 'language=zh-CN')
  })

  test('aceita a nota dentro de PronunciationAssessment (o outro formato do Azure)', async ({
    assert,
  }) => {
    const nested = {
      RecognitionStatus: 'Success',
      NBest: [
        {
          PronunciationAssessment: { PronScore: 88 },
          Words: [
            {
              Word: 'hi',
              Offset: 0,
              Duration: 2_000_000,
              PronunciationAssessment: { AccuracyScore: 70 },
              Phonemes: [{ Phoneme: 'h', PronunciationAssessment: { AccuracyScore: 40 } }],
            },
          ],
        },
      ],
    }
    const result = await new AzurePronunciationProvider(
      OPTIONS,
      fakeFetch(json(200, nested)).fetcher
    ).assess(REQUEST)
    assert.equal(result.score, 88)
    assert.deepEqual(result.words[0]!.sounds, [{ sound: 'h', score: 40 }])
    assert.equal(result.words[0]!.score, 70)
  })

  test('sem fala na gravação: nenhuma palavra', async ({ assert }) => {
    const result = await new AzurePronunciationProvider(
      OPTIONS,
      fakeFetch(json(200, { RecognitionStatus: 'InitialSilenceTimeout' })).fetcher
    ).assess(REQUEST)
    assert.deepEqual(result, { score: 0, words: [] })
  })

  test('cada erro vira um código', async ({ assert }) => {
    const cases: [Response | (() => never), string][] = [
      [new Response('', { status: 401 }), 'chave_invalida'],
      [new Response('Out of call volume quota', { status: 403 }), 'sem_credito'],
      [new Response('forbidden', { status: 403 }), 'chave_invalida'],
      [new Response('', { status: 429 }), 'limite_provedor'],
      [new Response('', { status: 500 }), 'provedor_fora'],
      [json(200, { RecognitionStatus: 'Error' }), 'provedor_fora'],
      [
        () => {
          throw new TypeError('fetch failed')
        },
        'provedor_fora',
      ],
    ]
    for (const [response, code] of cases) {
      const provider = new AzurePronunciationProvider(OPTIONS, fakeFetch(response).fetcher)
      assert.equal(await codeOf(provider.assess(REQUEST)), code)
    }
  })

  test('sem região não há chave do app (fica de fora)', async ({ assert }) => {
    const provider = new AzurePronunciationProvider({ ...OPTIONS, region: null })
    assert.isNull(provider.appKey)
  })
})

test.group('nota de pronúncia: WAV e a tela', () => {
  test('só aceita WAV PCM 16 bits mono, a 16 ou 8 kHz', ({ assert }) => {
    assert.equal(wavSampleRate(fakeWav(10)), 16_000)
    assert.equal(wavSampleRate(fakeWav(10, 8_000)), 8_000)
    assert.isNull(wavSampleRate(fakeWav(10, 44_100)))
    assert.isNull(wavSampleRate(new Uint8Array(100)))
    const stereo = fakeWav(10)
    stereo.writeUInt16LE(2, 22)
    assert.isNull(wavSampleRate(stereo))
  })

  test('cada palavra no lugar dela, como saiu, com o som e a dica', ({ assert }) => {
    const view = viewOf(
      { text: 'I tink it is good.', language: 'en' },
      {
        score: 80,
        words: [
          { word: 'i', score: 97, offsetMs: 0, durationMs: 100, sounds: [] },
          {
            word: 'think',
            score: 70,
            offsetMs: 100,
            durationMs: 200,
            sounds: [
              { sound: 'θ', score: 20 },
              { sound: 'ɪ', score: 90 },
              { sound: 'ŋ', score: 90 },
              { sound: 'k', score: 90 },
            ],
          },
          { word: 'it', score: 95, offsetMs: 300, durationMs: 100, sounds: [] },
        ],
      },
      'azure'
    )
    assert.deepEqual(
      view.words.map((word) => [word.word, word.start, word.end, word.level]),
      [
        ['I', 0, 1, 'bem'],
        // a transcrição tinha "tink": a palavra do provedor não está no texto
        ['think', -1, -1, 'treinar'],
        ['it', 7, 9, 'bem'],
      ]
    )
    assert.deepEqual(view.words[1]!.sound, {
      sound: 'θ',
      score: 20,
      label: 'th',
      tip: 'Ponha a ponta da língua entre os dentes e sopre o ar, sem voz. Não é “t” nem “f”.',
    })
  })
})
