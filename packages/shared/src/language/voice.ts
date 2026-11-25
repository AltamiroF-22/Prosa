import type { LanguageAdapter } from './adapter.js'

/** O que importa de uma voz do navegador (SpeechSynthesisVoice). */
export interface VoiceLike {
  lang: string
  name: string
}

/**
 * Escolhe a voz do navegador para o idioma, seguindo a ordem de
 * `adapter.voiceLocales`. Devolve null quando não há voz aceitável: o
 * mandarim não aceita uma voz de cantonês (zh-HK) no lugar, por exemplo.
 */
export function pickVoice<Voice extends VoiceLike>(
  voices: readonly Voice[],
  adapter: Pick<LanguageAdapter, 'voiceLocales'>
): Voice | null {
  const normalized = voices.map((voice) => ({
    voice,
    lang: voice.lang.replace(/_/g, '-').toLowerCase(),
  }))

  for (const preferred of adapter.voiceLocales) {
    const prefix = preferred.toLowerCase()
    const match = normalized.find(
      ({ lang }) => lang === prefix || lang.startsWith(`${prefix}-`)
    )
    if (match) return match.voice
  }
  return null
}
