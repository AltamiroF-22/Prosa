import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { FetchError } from 'ofetch'
import { AUDIO_SLOW_RATE, getLanguageAdapter, type AudioErrorCode } from '@prosa/shared'
import { resetAudioNotices } from '~/composables/useAudio'

/**
 * A ordem do áudio no front: gravação humana (palavra em mandarim) →
 * áudio gerado no servidor → voz do navegador com aviso. A API de áudio é
 * simulada: o front nunca chama provedor de voz.
 */
const zh = getLanguageAdapter('zh')
const en = getLanguageAdapter('en')

const fake = vi.hoisted(() => ({
  requests: [] as { text: string; language: string; voice: string }[],
  /** null: a API devolve o link; um código: responde o erro; 'rede': sem resposta. */
  failWith: null as null | string | ((text: string) => string | null),
}))

mockNuxtImport('useAudioApi', () => () => ({
  async clip(text: string, language: string, voice = 'f') {
    fake.requests.push({ text, language, voice })
    const code = typeof fake.failWith === 'function' ? fake.failWith(text) : fake.failWith
    if (code === 'rede') throw new FetchError('sem resposta')
    if (code) {
      throw Object.assign(new FetchError('erro'), {
        status: 503,
        data: { code, message: '…', attempts: [] },
      })
    }
    return { url: `https://arquivos.test/${encodeURIComponent(text)}.mp3`, cached: false, provider: 'x' }
  },
}))

function installSpeech(voices: { name: string; lang: string }[]) {
  const spoken: { text: string; lang: string; rate: number; voice: string | undefined }[] = []
  const synth = {
    getVoices: () => voices,
    speak: (utterance: SpeechSynthesisUtterance) =>
      spoken.push({
        text: utterance.text,
        lang: utterance.lang,
        rate: utterance.rate,
        voice: utterance.voice?.name,
      }),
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

/** Audio falso: as gravações em /audio/ só existem se `recordings` for true; os links da API sempre tocam. */
function installAudio({ recordings }: { recordings: boolean }) {
  const played: { src: string; rate: number }[] = []
  vi.stubGlobal(
    'Audio',
    class {
      playbackRate = 1
      private listeners: Record<string, (() => void)[]> = {}
      constructor(private src: string) {}
      addEventListener(event: string, listener: () => void) {
        ;(this.listeners[event] ??= []).push(listener)
      }
      play() {
        if (this.src.startsWith('/audio/') && !recordings) return Promise.reject(new Error('404'))
        played.push({ src: this.src, rate: this.playbackRate })
        // termina logo depois de começar
        setTimeout(() => this.listeners.ended?.forEach((listener) => listener()), 0)
        return Promise.resolve()
      }
      pause() {}
    }
  )
  return played
}

const fileOf = (text: string) => `https://arquivos.test/${encodeURIComponent(text)}.mp3`

describe('useAudio: a ordem do áudio', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fake.requests.length = 0
    fake.failWith = null
    resetAudioNotices()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('1. palavra em mandarim com gravação: toca a gravação, sem pedir à API', async () => {
    const spoken = installSpeech([])
    const played = installAudio({ recordings: true })

    const result = await useAudio().playWord('了解', zh)

    expect(result.via).toBe('recording')
    expect(played.map((item) => item.src)).toEqual([`/audio/zh/${encodeURIComponent('cmn-了解.mp3')}`])
    expect(fake.requests).toEqual([])
    expect(spoken).toEqual([])
  })

  it('2. palavra sem gravação: toca o áudio gerado no servidor', async () => {
    const spoken = installSpeech([{ name: 'Microsoft Huihui', lang: 'zh-CN' }])
    const played = installAudio({ recordings: false })

    const result = await useAudio().playWord('饕餮', zh)

    expect(result).toEqual({ via: 'generated', reason: null, browser: null })
    expect(fake.requests).toEqual([{ text: '饕餮', language: 'zh', voice: 'f' }])
    expect(played.map((item) => item.src)).toEqual([fileOf('饕餮')])
    expect(spoken).toEqual([])
  })

  it('inglês não tem gravação: vai direto ao servidor', async () => {
    installSpeech([])
    const played = installAudio({ recordings: true })

    const result = await useAudio().playWord('trust', en)

    expect(result.via).toBe('generated')
    expect(played.map((item) => item.src)).toEqual([fileOf('trust')])
  })

  it.each(['sem_credito', 'provedor_fora', 'limite_usuario', 'teto_mensal', 'nao_configurado'] as const)(
    '3. servidor sem áudio (%s): cai para a voz do navegador, sem travar',
    async (code: AudioErrorCode) => {
      const spoken = installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
      installAudio({ recordings: false })
      fake.failWith = code

      const result = await useAudio().play('I like tea.', en)

      expect(result).toEqual({ via: 'voice', reason: code, browser: null })
      expect(spoken.map((item) => item.text)).toEqual(['I like tea.'])
    }
  )

  it('sem resposta do servidor: motivo "rede", e a voz do navegador fala', async () => {
    const spoken = installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
    installAudio({ recordings: false })
    fake.failWith = 'rede'

    const result = await useAudio().play('hello', en)

    expect(result.reason).toBe('rede')
    expect(spoken).toHaveLength(1)
  })

  it('o aviso da voz do navegador é discreto: uma vez por motivo', async () => {
    installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
    installAudio({ recordings: false })
    fake.failWith = 'sem_credito'
    const audio = useAudio()

    const first = audio.notice(en, await audio.play('one', en))
    const second = audio.notice(en, await audio.play('two', en))

    expect(first).toContain('sem crédito')
    expect(second).toBeNull()
    // o áudio gerado não gera aviso
    fake.failWith = null
    expect(audio.notice(en, await audio.play('three', en))).toBeNull()
  })

  it('sem áudio gerado e sem voz chinesa no navegador: avisa sempre', async () => {
    const spoken = installSpeech([
      { name: 'Microsoft Maria', lang: 'pt-BR' },
      { name: 'Microsoft Zira', lang: 'en-US' },
    ])
    installAudio({ recordings: false })
    fake.failWith = 'provedor_fora'
    const audio = useAudio()

    const result = await audio.play('我们去北京。', zh)

    expect(result).toEqual({ via: 'none', reason: 'provedor_fora', browser: 'no-voice' })
    expect(spoken).toEqual([])
    expect(audio.notice(zh, result)).toContain('não tem voz de 中文')
    expect(audio.notice(zh, result)).toContain('não tem voz de 中文')
  })

  it('com voz de mandarim no navegador, usa ela (e não a de cantonês)', async () => {
    const spoken = installSpeech([
      { name: 'Cantonês', lang: 'zh-HK' },
      { name: 'Microsoft Huihui', lang: 'zh-CN' },
    ])
    installAudio({ recordings: false })
    fake.failWith = 'nao_configurado'

    await useAudio().play('我们去北京。', zh)

    expect(spoken.map((item) => item.voice)).toEqual(['Microsoft Huihui'])
  })

  it('ditado lento: o mesmo arquivo mais devagar, e a voz do navegador também', async () => {
    const spoken = installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
    const played = installAudio({ recordings: false })
    const audio = useAudio()

    await audio.play('Slowly.', en, { slow: true })
    expect(played).toEqual([{ src: fileOf('Slowly.'), rate: AUDIO_SLOW_RATE }])
    expect(fake.requests).toHaveLength(1)

    fake.failWith = 'provedor_fora'
    await audio.play('Slowly.', en, { slow: true })
    expect(spoken[0]?.rate).toBeCloseTo(en.speechRate * AUDIO_SLOW_RATE)
  })

  it('voz masculina: pede a voz "m" ao servidor', async () => {
    installSpeech([])
    installAudio({ recordings: false })

    await useAudio().play('hello', en, { voice: 'm' })

    expect(fake.requests[0]?.voice).toBe('m')
  })

  it('texto longo: frase a frase, em ordem; se o servidor falha no meio, o navegador lê o resto', async () => {
    const spoken = installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
    const played = installAudio({ recordings: false })
    const sentence = (n: number) => `Sentence number ${n} ${'is long enough to fill the chunk '.repeat(4)}.`
    const text = [1, 2, 3].map(sentence).join(' ')

    const result = await useAudio().playLong(text, en)

    expect(result.via).toBe('generated')
    expect(fake.requests.map((item) => item.text)).toEqual([1, 2, 3].map(sentence))
    expect(played).toHaveLength(3)
    expect(spoken).toEqual([])

    fake.requests.length = 0
    fake.failWith = (chunk) => (chunk.startsWith('Sentence number 2') ? 'sem_credito' : null)
    const fallback = await useAudio().playLong(text, en)

    expect(fallback).toEqual({ via: 'voice', reason: 'sem_credito', browser: null })
    expect(spoken.map((item) => item.text)).toEqual([[2, 3].map(sentence).join(' ')])
  })
})
