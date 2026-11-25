import { pickVoice, type LanguageAdapter } from '@prosa/shared'

/**
 * - `recording`: tocou a gravação humana da palavra;
 * - `voice`: falou com a voz do navegador;
 * - `no-voice`: o navegador não tem voz para o idioma (nada foi falado);
 * - `unsupported`: o navegador não tem síntese de voz.
 */
export type SpeakResult = 'recording' | 'voice' | 'no-voice' | 'unsupported'

const VOICES_TIMEOUT_MS = 1500

/** As vozes do Chrome chegam depois de a página abrir: espera o voiceschanged. */
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis
  const now = synth.getVoices()
  if (now.length > 0) return Promise.resolve(now)

  return new Promise((resolve) => {
    const done = () => {
      synth.removeEventListener('voiceschanged', done)
      clearTimeout(timer)
      resolve(synth.getVoices())
    }
    const timer = setTimeout(done, VOICES_TIMEOUT_MS)
    synth.addEventListener('voiceschanged', done)
  })
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Ouvir palavras e frases. A voz do navegador (Web Speech) segue o
 * LanguageAdapter: locale, velocidade e quais vozes servem. Para uma
 * palavra solta, toca antes a gravação humana, quando o idioma tem
 * (adapter.wordAudioPath) e o arquivo existe.
 */
export function useSpeech() {
  const supported = () => typeof window !== 'undefined' && 'speechSynthesis' in window
  let player: HTMLAudioElement | null = null

  function stop() {
    player?.pause()
    player = null
    if (supported()) window.speechSynthesis.cancel()
  }

  async function speak(
    text: string,
    adapter: LanguageAdapter,
    rate = adapter.speechRate
  ): Promise<SpeakResult> {
    if (!supported()) return 'unsupported'
    const voice = pickVoice(await loadVoices(), adapter)
    // sem voz do idioma, o navegador ficaria mudo (ou leria com sotaque errado)
    if (!voice) return 'no-voice'

    stop()
    // o Chrome ignora um speak() chamado logo depois do cancel()
    await wait(60)
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = rate
    window.speechSynthesis.speak(utterance)
    return 'voice'
  }

  async function speakWord(term: string, adapter: LanguageAdapter): Promise<SpeakResult> {
    const path = adapter.wordAudioPath(term)
    if (path && typeof Audio !== 'undefined') {
      stop()
      const audio = new Audio(`/audio/${path.split('/').map(encodeURIComponent).join('/')}`)
      player = audio
      try {
        await audio.play()
        return 'recording'
      } catch {
        // sem gravação para essa palavra: cai para a voz do navegador
        player = null
      }
    }
    return speak(term, adapter)
  }

  /** O aviso para quando não há voz: o que fazer para ter uma. */
  function noVoiceMessage(adapter: LanguageAdapter, result: SpeakResult) {
    if (result === 'unsupported') return 'Este navegador não tem voz.'
    return (
      `Este navegador não tem voz de ${adapter.label}. No Windows: Configurações → Hora e idioma → ` +
      'Fala → Adicionar vozes, e abra o navegador de novo. No Edge já funciona.'
    )
  }

  return { supported, speak, speakWord, stop, noVoiceMessage }
}
