import {
  AiError,
  type AiErrorCode,
  type AiProvider,
  type AiUsage,
  type JsonRequest,
  type JsonResponse,
} from '#services/ai/ai_provider'

const API = 'https://api.openai.com/v1'
const TIMEOUT_MS = 120_000

export interface OpenAiOptions {
  /** Chave do app (.env), de reserva. */
  appKey: string | null
  model: string
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  usdPerMTokInput: number
  usdPerMTokOutput: number
}

/** O que usamos da resposta da Responses API. */
interface OpenAiResponse {
  status?: string
  model?: string
  incomplete_details?: { reason?: string } | null
  output?: {
    type?: string
    content?: { type?: string; text?: string; refusal?: string }[]
  }[]
  usage?: { input_tokens?: number; output_tokens?: number }
}

/**
 * ChatGPT, pela Responses API da OpenAI (sem SDK: um fetch, como a
 * ElevenLabs). A resposta vem por saída estruturada (`text.format` com
 * json_schema em modo estrito); o serviço que usa ainda confere tudo.
 *
 * Recusa e resposta cortada não vêm como erro HTTP: a recusa é um pedaço
 * `refusal` da mensagem, e a resposta cortada tem `status: incomplete`.
 */
export default class OpenAiProvider implements AiProvider {
  readonly name = 'openai'
  readonly label = 'ChatGPT (OpenAI)'

  constructor(
    private options: OpenAiOptions,
    private fetcher: typeof fetch = fetch
  ) {}

  get model() {
    return this.options.model
  }

  get appKey() {
    return this.options.appKey
  }

  costUsd({ inputTokens, outputTokens }: AiUsage) {
    return (
      (inputTokens * this.options.usdPerMTokInput + outputTokens * this.options.usdPerMTokOutput) /
      1_000_000
    )
  }

  async checkKey(apiKey: string) {
    // listar modelos não gasta tokens
    const response = await this.call('/models', { headers: this.headers(apiKey) })
    if (!response.ok) throw await openAiError(response)
  }

  async json({
    apiKey,
    system,
    prompt,
    schema,
    maxTokens = 16_000,
  }: JsonRequest): Promise<JsonResponse> {
    const response = await this.call('/responses', {
      method: 'POST',
      headers: { ...this.headers(apiKey), 'content-type': 'application/json' },
      body: JSON.stringify({
        model: this.options.model,
        instructions: system,
        input: prompt,
        max_output_tokens: maxTokens,
        reasoning: { effort: this.options.effort },
        text: { format: { type: 'json_schema', name: 'resposta', schema, strict: true } },
        // o app guarda o que precisa; a OpenAI não precisa guardar a conversa
        store: false,
      }),
    })
    if (!response.ok) throw await openAiError(response)

    const body = (await response.json()) as OpenAiResponse
    const usage: AiUsage = {
      inputTokens: body.usage?.input_tokens ?? 0,
      outputTokens: body.usage?.output_tokens ?? 0,
    }

    const parts = (body.output ?? [])
      .filter((item) => item.type === 'message')
      .flatMap((item) => item.content ?? [])
    if (parts.some((part) => part.type === 'refusal')) {
      throw new AiError('recusada', 'O modelo recusou o pedido', usage)
    }
    if (body.status === 'incomplete') {
      const reason = body.incomplete_details?.reason ?? 'desconhecido'
      throw new AiError(
        reason === 'content_filter' ? 'recusada' : 'invalida',
        `A resposta veio incompleta (${reason})`,
        usage
      )
    }
    if (body.status !== 'completed') {
      throw new AiError('provedor_fora', `A OpenAI respondeu ${body.status ?? 'sem status'}`, usage)
    }

    const text = parts
      .filter((part) => part.type === 'output_text')
      .map((part) => part.text ?? '')
      .join('')
    try {
      return { json: JSON.parse(text), usage, model: body.model ?? this.options.model }
    } catch {
      throw new AiError('invalida', 'A resposta não é JSON', usage)
    }
  }

  private headers(apiKey: string) {
    return { authorization: `Bearer ${apiKey}` }
  }

  private async call(path: string, init: RequestInit) {
    try {
      return await this.fetcher(`${API}${path}`, {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new AiError('provedor_fora', 'A OpenAI não respondeu')
    }
  }
}

/** Traduz a resposta de erro da OpenAI para um AiError. */
export async function openAiError(response: Response): Promise<AiError> {
  let code = ''
  let message = ''
  try {
    const body = (await response.json()) as {
      error?: { code?: string; type?: string; message?: string }
    }
    code = body.error?.code ?? body.error?.type ?? ''
    message = body.error?.message ?? ''
  } catch {
    // corpo vazio ou não-JSON: decide só pelo código
  }
  return new AiError(
    classifyOpenAiError(response.status, code),
    `OpenAI ${response.status} ${code} ${message}`.trim()
  )
}

/** A regra, separada para testar sem rede. */
export function classifyOpenAiError(httpStatus: number, code: string): AiErrorCode {
  // a OpenAI avisa crédito esgotado com 429 insufficient_quota
  if (code === 'insufficient_quota' || code === 'billing_hard_limit_reached') return 'sem_credito'
  if (httpStatus === 401 || httpStatus === 403) return 'chave_invalida'
  if (httpStatus === 429) return 'limite_provedor'
  return 'provedor_fora'
}
