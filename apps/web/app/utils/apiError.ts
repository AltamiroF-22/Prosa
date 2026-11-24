import { FetchError } from 'ofetch'

interface ApiErrorBody {
  errors?: { message: string, field?: string }[]
}

/**
 * Transforma um erro da API em um texto para mostrar na tela.
 * `fallbacks` troca a mensagem de um status específico (ex.: 400 no login).
 */
export function apiErrorMessage(error: unknown, fallbacks: Record<number, string> = {}): string {
  if (error instanceof FetchError) {
    if (error.status === undefined) {
      return 'Não foi possível falar com o servidor. Tente de novo em instantes.'
    }

    const fallback = fallbacks[error.status]
    if (fallback) {
      return fallback
    }

    // 422 (validação) e 429 (rate limit) já chegam com mensagem em português
    const message = (error.data as ApiErrorBody | undefined)?.errors?.[0]?.message
    if (message && (error.status === 422 || error.status === 429)) {
      return message
    }
  }

  return 'Algo deu errado. Tente de novo.'
}
