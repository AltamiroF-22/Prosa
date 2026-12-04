import { test } from '@japa/runner'
import OpenAiProvider, { classifyOpenAiError } from '#services/ai/openai_provider'
import { AiError } from '#services/ai/ai_provider'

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
  return new OpenAiProvider(
    {
      appKey: null,
      model: 'gpt-6.2-sol',
      effort: 'medium',
      usdPerMTokInput: 2,
      usdPerMTokOutput: 10,
    },
    fetcher
  )
}

const request = {
  apiKey: 'sk-chave',
  system: 'Responda em JSON.',
  prompt: '{"marks":[]}',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['ok'],
    properties: { ok: { type: 'boolean' } },
  },
}

/** Uma resposta da Responses API com o texto dado. */
const completed = (text: string, extra: Record<string, unknown> = {}) => ({
  status: 'completed',
  model: 'gpt-6.2-sol-2026-11-01',
  output: [
    { type: 'reasoning', summary: [] },
    { type: 'message', content: [{ type: 'output_text', text }] },
  ],
  usage: { input_tokens: 1000, output_tokens: 200 },
  ...extra,
})

async function failure(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    if (error instanceof AiError) return error.code
    throw error
  }
  throw new Error('esperava um AiError')
}

test.group('OpenAiProvider', () => {
  test('pede JSON estrito pela Responses API, com a chave no header', async ({ assert }) => {
    const { fetcher, calls } = fakeFetch(() => json(200, completed('{"ok":true}')))

    const result = await provider(fetcher).json(request)

    assert.deepEqual(result.json, { ok: true })
    assert.deepEqual(result.usage, { inputTokens: 1000, outputTokens: 200 })
    assert.equal(result.model, 'gpt-6.2-sol-2026-11-01')
    assert.equal(calls[0].url, 'https://api.openai.com/v1/responses')
    assert.equal((calls[0].init.headers as Record<string, string>).authorization, 'Bearer sk-chave')
    const body = JSON.parse(String(calls[0].init.body))
    assert.deepInclude(body, {
      model: 'gpt-6.2-sol',
      instructions: 'Responda em JSON.',
      input: '{"marks":[]}',
      reasoning: { effort: 'medium' },
      store: false,
    })
    assert.deepEqual(body.text.format, {
      type: 'json_schema',
      name: 'resposta',
      schema: request.schema,
      strict: true,
    })
  })

  test('custo pelos tokens', ({ assert }) => {
    const openai = provider(fakeFetch(() => json(200, {})).fetcher)
    assert.equal(openai.costUsd({ inputTokens: 1000, outputTokens: 200 }), 0.004)
  })

  test('recusa, resposta cortada e JSON quebrado', async ({ assert }) => {
    const refusal = fakeFetch(() =>
      json(200, {
        ...completed(''),
        output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'Não posso.' }] }],
      })
    )
    const cut = fakeFetch(() =>
      json(
        200,
        completed('{"ok":', {
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
        })
      )
    )
    const broken = fakeFetch(() => json(200, completed('não é json')))

    assert.equal(await failure(provider(refusal.fetcher).json(request)), 'recusada')
    assert.equal(await failure(provider(cut.fetcher).json(request)), 'invalida')
    assert.equal(await failure(provider(broken.fetcher).json(request)), 'invalida')
  })

  test('erros: chave, crédito, limite, servidor e rede', async ({ assert }) => {
    const wrongKey = fakeFetch(() => json(401, { error: { code: 'invalid_api_key' } }))
    const noCredit = fakeFetch(() => json(429, { error: { code: 'insufficient_quota' } }))
    const busy = fakeFetch(() => json(429, { error: { code: 'rate_limit_exceeded' } }))
    const down = fakeFetch(() => new Response('erro', { status: 502 }))
    const offline = fakeFetch(() => Promise.reject(new TypeError('fetch failed')))

    assert.equal(await failure(provider(wrongKey.fetcher).json(request)), 'chave_invalida')
    assert.equal(await failure(provider(noCredit.fetcher).json(request)), 'sem_credito')
    assert.equal(await failure(provider(busy.fetcher).json(request)), 'limite_provedor')
    assert.equal(await failure(provider(down.fetcher).json(request)), 'provedor_fora')
    assert.equal(await failure(provider(offline.fetcher).json(request)), 'provedor_fora')
    assert.equal(classifyOpenAiError(403, ''), 'chave_invalida')
  })

  test('checkKey lista os modelos, sem gastar tokens', async ({ assert }) => {
    const ok = fakeFetch(() => json(200, { data: [] }))
    const wrong = fakeFetch(() => json(401, { error: { code: 'invalid_api_key' } }))

    await provider(ok.fetcher).checkKey('sk-chave')
    assert.equal(ok.calls[0].url, 'https://api.openai.com/v1/models')
    assert.equal(await failure(provider(wrong.fetcher).checkKey('sk-chave')), 'chave_invalida')
  })
})
