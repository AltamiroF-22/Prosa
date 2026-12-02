import type { AudioClipView, AudioSettingsView, AudioVoice, LanguageCode } from '@prosa/shared'

/**
 * Chamadas da API de áudio. O front nunca fala com provedor de voz: pede
 * o link do arquivo ao servidor. Os testes trocam este composable por um
 * falso.
 */
export function useAudioApi() {
  const api = useApi()

  return {
    /** O link do áudio do texto. Erro 429/503 traz um AudioUnavailable no corpo. */
    async clip(text: string, language: LanguageCode, voice: AudioVoice = 'f') {
      const response = await api<{ data: AudioClipView }>('/audio', {
        query: { text, language, voice },
      })
      return response.data
    },

    async settings() {
      const response = await api<{ data: AudioSettingsView }>('/audio/settings')
      return response.data
    },

    async saveKey(provider: string, apiKey: string) {
      const response = await api<{ data: AudioSettingsView }>(`/audio/keys/${provider}`, {
        method: 'PUT',
        body: { apiKey },
      })
      return response.data
    },

    async deleteKey(provider: string) {
      const response = await api<{ data: AudioSettingsView }>(`/audio/keys/${provider}`, {
        method: 'DELETE',
      })
      return response.data
    },
  }
}
