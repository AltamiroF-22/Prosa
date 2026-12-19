import type { Tip, TipsView } from '@prosa/shared'

/**
 * Chamadas das dicas dos primeiros passos (VUL-51). Quem lê é o store
 * `tips`. Os testes trocam este composable por um falso.
 */
export function useTipsApi() {
  const api = useApi()

  return {
    async show() {
      const response = await api<{ data: TipsView }>('/tips')
      return response.data
    },

    async dismiss(tips: Tip[]) {
      const response = await api<{ data: TipsView }>('/tips/seen', {
        method: 'POST',
        body: { tips },
      })
      return response.data
    },
  }
}
