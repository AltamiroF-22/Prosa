import type {
  AudioClipView,
  AudioSettingsView,
  AudioVoicesView,
  LanguageCode,
  TextAudioPiecesView,
  TextAudioPieceView,
  TimedAudioView,
  VoiceRef,
} from '@prosa/shared'

/**
 * Chamadas da API de áudio. O front nunca fala com provedor de voz: pede
 * o link do arquivo ao servidor. Os testes trocam este composable por um
 * falso.
 */
export function useAudioApi() {
  const api = useApi()

  return {
    /**
     * O link do áudio do texto, na voz escolhida pelo usuário (ou a padrão).
     * Com `voice`, só aquela voz (a amostra em Configurações). Erro 429/503
     * traz um AudioUnavailable no corpo.
     */
    async clip(text: string, language: LanguageCode, voice?: VoiceRef) {
      const response = await api<{ data: AudioClipView }>('/audio', {
        query: { text, language, ...voice },
      })
      return response.data
    },

    /**
     * Uma frase solta (a revisão) e o tempo de cada palavra, com a posição
     * no texto sem os espaços das pontas. Erros como `clip`.
     */
    async timedClip(text: string, language: LanguageCode) {
      const response = await api<{ data: TimedAudioView }>('/audio/timed', {
        query: { text, language },
      })
      return response.data
    },

    /** Os pedaços (parágrafos) do texto para o "Ouvir tudo", sem gerar nada. */
    async textPieces(textId: number) {
      const response = await api<{ data: TextAudioPiecesView }>(`/texts/${textId}/audio/pieces`)
      return response.data
    },

    /**
     * O áudio de um pedaço do texto e o tempo de cada palavra. Erro 429/503
     * traz um AudioUnavailable no corpo, como `clip`.
     */
    async textPiece(textId: number, index: number) {
      const response = await api<{ data: TextAudioPieceView }>(
        `/texts/${textId}/audio/pieces/${index}`
      )
      return response.data
    },

    /** As frases do texto para o shadowing, sem gerar nada. */
    async textSentences(textId: number) {
      const response = await api<{ data: TextAudioPiecesView }>(`/texts/${textId}/audio/sentences`)
      return response.data
    },

    /**
     * O áudio de uma frase do texto (gerada inteira, sozinha) e o tempo de
     * cada palavra. Erros como `textPiece`.
     */
    async textSentence(textId: number, index: number) {
      const response = await api<{ data: TextAudioPieceView }>(
        `/texts/${textId}/audio/sentences/${index}`
      )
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

    /** As vozes da conta da chave em uso, para escolher a do idioma. */
    async voices(language: LanguageCode) {
      const response = await api<{ data: AudioVoicesView }>('/audio/voices', {
        query: { language },
      })
      return response.data
    },

    async saveVoice(language: LanguageCode, voiceId: string) {
      const response = await api<{ data: AudioVoicesView }>(`/audio/voices/${language}`, {
        method: 'PUT',
        body: { voiceId },
      })
      return response.data
    },

    /** Volta para a voz padrão do app. */
    async resetVoice(language: LanguageCode) {
      const response = await api<{ data: AudioVoicesView }>(`/audio/voices/${language}`, {
        method: 'DELETE',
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
