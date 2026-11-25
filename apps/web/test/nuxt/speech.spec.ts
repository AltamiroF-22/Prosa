import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLanguageAdapter } from '@prosa/shared'

/**
 * Bug encontrado no navegador: o mandarim ficava mudo, sem aviso, num
 * Chrome que só tinha vozes de português e inglês. Agora o useSpeech
 * diz que falta voz, e para palavras toca a gravação humana quando há.
 */
const zh = getLanguageAdapter('zh')
const en = getLanguageAdapter('en')

function installSpeech(voices: { name: string; lang: string }[]) {
  const spoken: { text: string; lang: string; voice: string | undefined }[] = []
  const synth = {
    getVoices: () => voices,
    speak: (utterance: SpeechSynthesisUtterance) =>
      spoken.push({ text: utterance.text, lang: utterance.lang, voice: utterance.voice?.name }),
    cancel: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  vi.stubGlobal('speechSynthesis', synth)
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      text: string
      lang = ''
      rate = 1
      voice: { name: string } | null = null
      constructor(text: string) {
        this.text = text
      }
    }
  )
  return spoken
}

function installAudio(available: boolean) {
  const played: string[] = []
  vi.stubGlobal(
    'Audio',
    class {
      constructor(private src: string) {}
      play() {
        if (!available) return Promise.reject(new Error('404'))
        played.push(this.src)
        return Promise.resolve()
      }
      pause() {}
    }
  )
  return played
}

describe('Ouvir (voz do navegador e gravações)', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('sem voz chinesa no navegador, avisa e não fala', async () => {
    const spoken = installSpeech([
      { name: 'Microsoft Maria', lang: 'pt-BR' },
      { name: 'Microsoft Zira', lang: 'en-US' },
    ])
    const speech = useSpeech()

    const result = await speech.speak('我们去北京。', zh)

    expect(result).toBe('no-voice')
    expect(spoken).toEqual([])
    expect(speech.noVoiceMessage(zh, result)).toContain('não tem voz de 中文')
  })

  it('com voz de mandarim, fala com ela (e não com a de cantonês)', async () => {
    const spoken = installSpeech([
      { name: 'Cantonês', lang: 'zh-HK' },
      { name: 'Microsoft Huihui', lang: 'zh-CN' },
    ])

    const result = await useSpeech().speak('我们去北京。', zh)

    expect(result).toBe('voice')
    expect(spoken).toEqual([{ text: '我们去北京。', lang: 'zh-CN', voice: 'Microsoft Huihui' }])
  })

  it('palavra em mandarim com gravação: toca a gravação, sem precisar de voz', async () => {
    const spoken = installSpeech([])
    const played = installAudio(true)

    const result = await useSpeech().speakWord('了解', zh)

    expect(result).toBe('recording')
    expect(played).toEqual([`/audio/zh/${encodeURIComponent('cmn-了解.mp3')}`])
    expect(spoken).toEqual([])
  })

  it('palavra sem gravação cai para a voz do navegador', async () => {
    const spoken = installSpeech([{ name: 'Microsoft Huihui', lang: 'zh-CN' }])
    installAudio(false)

    const result = await useSpeech().speakWord('饕餮', zh)

    expect(result).toBe('voice')
    expect(spoken.map((item) => item.text)).toEqual(['饕餮'])
  })

  it('inglês não tem gravação: vai direto para a voz', async () => {
    const spoken = installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
    const played = installAudio(true)

    const result = await useSpeech().speakWord('trust', en)

    expect(result).toBe('voice')
    expect(played).toEqual([])
    expect(spoken.map((item) => item.voice)).toEqual(['Microsoft Zira'])
  })
})
