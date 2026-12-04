/**
 * Um provedor de IA que devolve JSON num esquema dado (saída
 * estruturada). Cada provedor tem uma implementação; quem monta o pedido
 * e confere a resposta é o serviço que usa (ex.: SenseAnalysisService).
 * Nenhum provedor sabe de usuário, banco ou relógio.
 */
export interface AiProvider {
  /** Nome curto (`anthropic`, `openai`): entra na chave do usuário e no registro de gasto. */
  readonly name: string
  /** Como aparece na tela Configurações. */
  readonly label: string
  readonly model: string
  /** Chave do app (.env), de reserva. Null: só quem trouxe a própria chave usa. */
  readonly appKey: string | null

  json(request: JsonRequest): Promise<JsonResponse>

  /** Custo estimado de um uso, em dólar (só para o registro de gasto). */
  costUsd(usage: AiUsage): number

  /** Confere uma chave antes de guardar, sem gastar tokens. Lança AiError('chave_invalida') se o provedor a recusa. */
  checkKey(apiKey: string): Promise<void>
}

export interface JsonRequest {
  /** A chave da chamada: a do usuário ou a do app. */
  apiKey: string
  system: string
  prompt: string
  /** JSON Schema da resposta. */
  schema: Record<string, unknown>
  maxTokens?: number
}

export interface AiUsage {
  inputTokens: number
  outputTokens: number
}

export interface JsonResponse {
  /** O JSON já lido, ainda sem conferir: quem usa valida (VineJS). */
  json: unknown
  usage: AiUsage
  /** O modelo que respondeu (pode ser o do fallback). */
  model: string
}

/**
 * - `sem_credito`: a conta do provedor está sem crédito;
 * - `limite_provedor`: o provedor recusou por excesso de pedidos;
 * - `provedor_fora`: o provedor não respondeu ou deu erro;
 * - `nao_configurado`: sem chave;
 * - `chave_invalida`: o provedor recusou a chave;
 * - `recusada`: o modelo recusou o pedido (filtro de segurança);
 * - `invalida`: a resposta não é JSON válido (ou veio cortada).
 */
export type AiErrorCode =
  | 'sem_credito'
  | 'limite_provedor'
  | 'provedor_fora'
  | 'nao_configurado'
  | 'chave_invalida'
  | 'recusada'
  | 'invalida'

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
    /** O que a chamada gastou antes de falhar (também conta no limite). */
    readonly usage: AiUsage = { inputTokens: 0, outputTokens: 0 }
  ) {
    super(message)
    this.name = 'AiError'
  }
}
