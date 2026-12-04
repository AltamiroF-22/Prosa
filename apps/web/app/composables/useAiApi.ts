import type { AiSettingsView } from '@prosa/shared'

/**
 * Chamadas da IA do usuário (tela Configurações): qual IA ele usa e as
 * chaves dele. O front nunca fala com provedor de IA. Os testes trocam
 * este composable por um falso.
 */
export function useAiApi() {
  const api = useApi()

  return {
    async settings() {
      const response = await api<{ data: AiSettingsView }>('/ai/settings')
      return response.data
    },

    async choose(provider: string) {
      const response = await api<{ data: AiSettingsView }>('/ai/provider', {
        method: 'PUT',
        body: { provider },
      })
      return response.data
    },

    async saveKey(provider: string, apiKey: string) {
      const response = await api<{ data: AiSettingsView }>(`/ai/keys/${provider}`, {
        method: 'PUT',
        body: { apiKey },
      })
      return response.data
    },

    async deleteKey(provider: string) {
      const response = await api<{ data: AiSettingsView }>(`/ai/keys/${provider}`, {
        method: 'DELETE',
      })
      return response.data
    },
  }
}
