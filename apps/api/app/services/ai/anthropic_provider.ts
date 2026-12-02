import Anthropic from '@anthropic-ai/sdk'
import {
  AiError,
  type AiProvider,
  type AiUsage,
  type JsonRequest,
  type JsonResponse,
} from '#services/ai/ai_provider'

export interface AnthropicOptions {
  apiKey: string | null
  model: string
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  usdPerMTokInput: number
  usdPerMTokOutput: number
}

/**
 * Claude, pelo SDK oficial. A resposta vem por saída estruturada
 * (`output_config.format` com json_schema), sem tool_choice forçado (que
 * dá 400 nos modelos atuais).
 *
 * O fallback do servidor (`fallbacks: "default"`) fica ligado: se o
 * filtro de segurança recusar o pedido, a própria API tenta outro modelo
 * na mesma chamada, e a marca não fica sem análise por isso.
 */
export default class AnthropicProvider implements AiProvider {
  readonly name = 'anthropic'

  constructor(
    private options: AnthropicOptions,
    private client: Anthropic | null = null
  ) {}

  get model() {
    return this.options.model
  }

  get available() {
    return Boolean(this.options.apiKey) || this.client !== null
  }

  costUsd({ inputTokens, outputTokens }: AiUsage) {
    return (
      (inputTokens * this.options.usdPerMTokInput + outputTokens * this.options.usdPerMTokOutput) /
      1_000_000
    )
  }

  async json({ system, prompt, schema, maxTokens = 16_000 }: JsonRequest): Promise<JsonResponse> {
    if (!this.available) throw new AiError('nao_configurado', 'Sem ANTHROPIC_API_KEY')

    let response: Anthropic.Beta.BetaMessage
    try {
      response = await this.sdk().beta.messages.create({
        model: this.options.model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: prompt }],
        output_config: { effort: this.options.effort, format: { type: 'json_schema', schema } },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      })
    } catch (error) {
      throw anthropicError(error)
    }

    const usage: AiUsage = {
      inputTokens:
        response.usage.input_tokens +
        (response.usage.cache_creation_input_tokens ?? 0) +
        (response.usage.cache_read_input_tokens ?? 0),
      outputTokens: response.usage.output_tokens,
    }

    if (response.stop_reason === 'refusal') {
      throw new AiError('recusada', 'O modelo recusou o pedido', usage)
    }
    if (response.stop_reason === 'max_tokens') {
      throw new AiError('invalida', 'A resposta veio cortada (max_tokens)', usage)
    }

    const text = response.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('')
    try {
      return { json: JSON.parse(text), usage, model: response.model }
    } catch {
      throw new AiError('invalida', 'A resposta não é JSON', usage)
    }
  }

  private sdk() {
    this.client ??= new Anthropic({ apiKey: this.options.apiKey!, timeout: 120_000 })
    return this.client
  }
}

/** Traduz os erros do SDK, do mais específico para o mais geral. */
export function anthropicError(error: unknown): AiError {
  if (error instanceof Anthropic.AuthenticationError) {
    return new AiError('chave_invalida', 'A Anthropic recusou a chave')
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return new AiError('chave_invalida', 'A chave não tem permissão para esse modelo')
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AiError('limite_provedor', 'Pedidos demais à Anthropic')
  }
  if (error instanceof Anthropic.BadRequestError) {
    // a Anthropic avisa crédito esgotado com 400 (invalid_request_error)
    if (/credit balance/i.test(error.message)) {
      return new AiError('sem_credito', 'A conta da Anthropic está sem crédito')
    }
    return new AiError('provedor_fora', `Pedido recusado: ${error.message}`)
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AiError('provedor_fora', 'A Anthropic não respondeu')
  }
  if (error instanceof Anthropic.APIError) {
    return new AiError('provedor_fora', `Erro da Anthropic (${error.status})`)
  }
  return new AiError('provedor_fora', error instanceof Error ? error.message : String(error))
}
