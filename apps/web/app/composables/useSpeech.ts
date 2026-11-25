import type { LanguageAdapter } from '@prosa/shared'

/**
 * A voz do navegador (Web Speech). O idioma e a velocidade vêm do
 * LanguageAdapter. Devolve false se o navegador não tem voz.
 */
export function useSpeech() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window

  function speak(text: string, adapter: LanguageAdapter, rate = adapter.speechRate): boolean {
    if (!supported) return false
    try {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = adapter.locale
      utterance.rate = rate
      const prefix = adapter.locale.slice(0, 2)
      const voice = window.speechSynthesis
        .getVoices()
        .find((candidate) => candidate.lang.replace('_', '-').startsWith(prefix))
      if (voice) utterance.voice = voice
      window.speechSynthesis.speak(utterance)
      return true
    } catch {
      return false
    }
  }

  function stop() {
    if (supported) window.speechSynthesis.cancel()
  }

  return { supported, speak, stop }
}
