import type {
  LanguageCode,
  PronunciationView,
  SpeechSettingsView,
  TranscriptionView,
} from '@prosa/shared'

/**
 * Chamadas da resposta falada (VUL-38). O front nunca fala com o provedor:
 * manda a gravação ao servidor, que transcreve e a descarta. Os testes
 * trocam este composable por um falso.
 */
export function useSpeechApi() {
  const api = useApi()

  return {
    /** Se dá para responder falando agora (sem isso, o botão "Falar" some). */
    async settings() {
      const response = await api<{ data: SpeechSettingsView }>('/speech/settings')
      return response.data
    },

    /**
     * O que a pessoa disse, como texto. Erro 429/503 traz um AudioUnavailable
     * no corpo (sem chave, sem crédito, limite).
     */
    async transcribe(audio: Blob, language: LanguageCode, durationMs: number) {
      const form = new FormData()
      form.append('language', language)
      form.append('durationMs', String(Math.max(1, Math.round(durationMs))))
      form.append('audio', audio, 'fala.webm')
      const response = await api<{ data: TranscriptionView }>('/speech/transcriptions', {
        method: 'POST',
        body: form,
      })
      return response.data
    },

    /**
     * A nota de cada palavra do que a pessoa disse (VUL-40): a gravação em
     * WAV 16 kHz mono (toWav16k) e o texto que o app entendeu. Só retorno:
     * não muda a data. Erro 429/503 traz um AudioUnavailable no corpo.
     */
    async pronounce(wav: Blob, language: LanguageCode, durationMs: number, text: string) {
      const form = new FormData()
      form.append('language', language)
      form.append('text', text)
      form.append('durationMs', String(Math.max(1, Math.round(durationMs))))
      form.append('audio', wav, 'fala.wav')
      const response = await api<{ data: PronunciationView }>('/speech/pronunciations', {
        method: 'POST',
        body: form,
      })
      return response.data
    },
  }
}
