/**
 * Responder falando (VUL-38): a gravação vai ao servidor, vira texto e é
 * descartada. A API e o front usam os mesmos tipos.
 */

/** A gravação mais longa aceita, em ms. O front para sozinho aqui. */
export const MAX_SPEECH_MS = 30_000

/** O maior arquivo aceito: 30 s de opus ficam bem abaixo disso. */
export const MAX_SPEECH_BYTES = 2 * 1024 * 1024

/** POST /speech/transcriptions: o que o app entendeu. */
export interface TranscriptionView {
  /** O que a pessoa disse, como o provedor transcreveu. Vazio: não entendeu nada. */
  text: string
  provider: string
}

/** GET /speech/settings: se dá para responder falando agora. */
export interface SpeechSettingsView {
  /**
   * Há como transcrever: a chave do usuário ou a do app, dentro do limite
   * do dia. Sem isso, o botão "Falar" some e a resposta é escrita.
   */
  available: boolean
  /** Segundos transcritos hoje com a chave do app, e o limite do dia. */
  appSecondsToday: number
  appDailySeconds: number
  maxMs: number
  /**
   * Há nota de pronúncia (VUL-40): depois de responder falando, a gravação
   * vai também para a nota de cada palavra. Sem isso, o front nem manda.
   */
  pronunciation: boolean
}
