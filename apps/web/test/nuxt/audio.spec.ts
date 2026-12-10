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
  requests: [] as { text: string; language: string }[],
  /** null: a API devolve o link; um código: responde o erro; 'rede': sem resposta. */
  failWith: null as null | string | ((text: string) => string | null),
  /** O "Ouvir tudo": os pedaços do texto e os pedidos de cada um, na ordem. */
  pieces: [] as { start: number; end: number; paragraph: number }[],
  pieceRequests: [] as string[],
  /** Um código: o pedido daquele pedaço (ou da lista, com -1) falha. */
  failPiece: null as null | ((index: number) => string | null),
  /** Quantos ms o servidor demora para devolver o link daquele texto. */
  delay: null as null | ((text: string) => number),
}))

/** O erro da API como o ofetch entrega: sem status é "rede". */
function apiError(code: string) {
  if (code === 'rede') return new FetchError('sem resposta')
  return Object.assign(new FetchError('erro'), {
    status: 503,
    data: { code, message: '…', attempts: [] },
  })
}

mockNuxtImport('useAudioApi', () => () => ({
  async clip(text: string, language: string) {
    fake.requests.push({ text, language })
    const ms = fake.delay?.(text) ?? 0
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms))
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
  async timedClip(text: string, language: string) {
    fake.requests.push({ text, language })
    const code = typeof fake.failWith === 'function' ? fake.failWith(text) : fake.failWith
    if (code) throw apiError(code)
    return {
      url: fileOf(text),
      cached: false,
      provider: 'x',
      words: [{ start: 0, end: 1, t0: 0, t1: 0.2 }],
    }
  },
  async textPieces(textId: number) {
    fake.pieceRequests.push('lista')
    const code = fake.failPiece?.(-1)
    if (code) throw apiError(code)
    return { textId, pieces: fake.pieces }
  },
  async textPiece(textId: number, index: number) {
    fake.pieceRequests.push(`pedaço ${index}`)
    const code = fake.failPiece?.(index)
    if (code) throw apiError(code)
    const piece = fake.pieces[index]!
    return {
      ...piece,
      index,
      url: `https://arquivos.test/${textId}-${index}.mp3`,
      cached: false,
      provider: 'x',
      words: [{ start: piece.start, end: piece.end, t0: 0, t1: 0.5 }],
    }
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
    pause: vi.fn(),
    resume: vi.fn(),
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
    fake.delay = null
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
    expect(fake.requests).toEqual([{ text: '饕餮', language: 'zh' }])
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

  it('frase solta com o tempo (a revisão): toca o arquivo e entrega as palavras', async () => {
    installSpeech([])
    const played = installAudio({ recordings: false })
    const timed: unknown[] = []

    const result = await useAudio().playTimed('I like tea.', en, {
      slow: true,
      onTimed: (clip) => timed.push(clip.words),
    })

    expect(result).toEqual({ via: 'generated', reason: null, browser: null })
    expect(fake.requests).toEqual([{ text: 'I like tea.', language: 'en' }])
    expect(played).toEqual([{ src: fileOf('I like tea.'), rate: AUDIO_SLOW_RATE }])
    expect(timed).toEqual([[{ start: 0, end: 1, t0: 0, t1: 0.2 }]])
  })

  it('frase solta sem áudio gerado: a voz do navegador lê, sem o tempo', async () => {
    const spoken = installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
    installAudio({ recordings: false })
    fake.failWith = 'sem_credito'
    const onTimed = vi.fn()

    const result = await useAudio().playTimed('I like tea.', en, { onTimed })

    expect(result).toEqual({ via: 'voice', reason: 'sem_credito', browser: null })
    expect(spoken.map((item) => item.text)).toEqual(['I like tea.'])
    expect(onTimed).not.toHaveBeenCalled()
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

  describe('o fim do som (onEnd) e um play novo', () => {
    it('avisa quando o arquivo acaba, e só uma vez', async () => {
      installSpeech([])
      installAudio({ recordings: false })
      const onEnd = vi.fn()
      const audio = useAudio()

      await audio.playWord('trust', en, { onEnd })
      expect(onEnd).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(10)
      audio.stop()
      expect(onEnd).toHaveBeenCalledTimes(1)
    })

    it('um play novo para o anterior, mesmo o que ainda esperava o servidor', async () => {
      installSpeech([])
      const played = installAudio({ recordings: false })
      fake.delay = (text) => (text === 'first' ? 50 : 0)
      const firstEnd = vi.fn()
      const audio = useAudio()

      const first = audio.playWord('first', en, { onEnd: firstEnd })
      const second = audio.playWord('second', en)
      // o anterior acaba na hora em que o novo começa
      expect(firstEnd).toHaveBeenCalledTimes(1)

      expect(await second).toEqual({ via: 'generated', reason: null, browser: null })
      // o link do primeiro chega depois, e ele não toca
      expect(await first).toEqual({ via: 'none', reason: null, browser: null })
      expect(played.map((item) => item.src)).toEqual([fileOf('second')])
      expect(firstEnd).toHaveBeenCalledTimes(1)
    })

    it('clicar de novo na mesma palavra recomeça', async () => {
      installSpeech([])
      const played = installAudio({ recordings: false })
      const audio = useAudio()

      await audio.playWord('trust', en)
      await audio.playWord('trust', en)

      expect(played.map((item) => item.src)).toEqual([fileOf('trust'), fileOf('trust')])
    })

    it('sem som nenhum: avisa o fim na hora', async () => {
      installSpeech([])
      installAudio({ recordings: false })
      fake.failWith = 'provedor_fora'
      const onEnd = vi.fn()

      const result = await useAudio().play('hello', en, { onEnd })

      expect(result.browser).toBe('no-voice')
      expect(onEnd).toHaveBeenCalledTimes(1)
    })
  })

  describe('Ouvir tudo (playText)', () => {
    const body = 'First paragraph.\n\nSecond one.\nThird.'
    const piecesOf = (...texts: string[]) =>
      texts.map((text, paragraph) => {
        const start = body.indexOf(text)
        return { start, end: start + text.length, paragraph }
      })

    beforeEach(() => {
      fake.pieces = piecesOf('First paragraph.', 'Second one.', 'Third.')
      fake.pieceRequests.length = 0
      fake.failPiece = null
    })

    it('toca pedaço a pedaço, em ordem, pedindo o próximo antes de o atual acabar', async () => {
      const spoken = installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
      const played = installAudio({ recordings: false })
      const seen: { index: number; words: number; requested: string[] }[] = []

      const result = await useAudio().playText(7, body, en, {
        onPiece: (piece) =>
          seen.push({ index: piece.index, words: piece.words.length, requested: [...fake.pieceRequests] }),
      })

      expect(result).toEqual({ via: 'generated', reason: null, browser: null })
      expect(played.map((item) => item.src)).toEqual([0, 1, 2].map((n) => `https://arquivos.test/7-${n}.mp3`))
      // quando o pedaço 0 começa, o 1 já foi pedido
      expect(seen[0]).toEqual({ index: 0, words: 1, requested: ['lista', 'pedaço 0', 'pedaço 1'] })
      expect(seen.map((item) => item.index)).toEqual([0, 1, 2])
      expect(fake.requests).toEqual([])
      expect(spoken).toEqual([])
    })

    it('lento: cada pedaço no mesmo arquivo, mais devagar', async () => {
      installSpeech([])
      const played = installAudio({ recordings: false })

      await useAudio().playText(7, body, en, { slow: true })

      expect(played.map((item) => item.rate)).toEqual([AUDIO_SLOW_RATE, AUDIO_SLOW_RATE, AUDIO_SLOW_RATE])
    })

    it('um pedaço sem áudio: a voz do navegador lê dele até o fim', async () => {
      const spoken = installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
      const played = installAudio({ recordings: false })
      fake.failPiece = (index) => (index === 1 ? 'limite_usuario' : null)

      const result = await useAudio().playText(7, body, en)

      expect(result).toEqual({ via: 'voice', reason: 'limite_usuario', browser: null })
      expect(played).toHaveLength(1)
      expect(spoken.map((item) => item.text)).toEqual(['Second one.\nThird.'])
    })

    it('sem a lista de pedaços (servidor fora): a voz do navegador lê o texto todo', async () => {
      const spoken = installSpeech([{ name: 'Microsoft Zira', lang: 'en-US' }])
      installAudio({ recordings: false })
      fake.failPiece = (index) => (index === -1 ? 'rede' : null)

      const result = await useAudio().playText(7, body, en)

      expect(result.reason).toBe('rede')
      expect(spoken.map((item) => item.text)).toEqual([body])
    })

    it('pausar não pula para o próximo pedaço; continuar e parar sim', async () => {
      installSpeech([])
      // um arquivo que só acaba quando o teste manda
      const players: { paused: boolean; end: () => void }[] = []
      vi.stubGlobal(
        'Audio',
        class {
          playbackRate = 1
          paused = true
          private ended: (() => void)[] = []
          constructor() {
            players.push(this as never)
          }
          addEventListener(event: string, listener: () => void) {
            if (event === 'ended') this.ended.push(listener)
          }
          play() {
            this.paused = false
            return Promise.resolve()
          }
          pause() {
            this.paused = true
          }
          end() {
            this.ended.forEach((listener) => listener())
          }
        }
      )
      const audio = useAudio()
      let done = false
      const playing = audio.playText(7, body, en).then((result) => {
        done = true
        return result
      })
      await vi.advanceTimersByTimeAsync(10)

      audio.pause()
      await vi.advanceTimersByTimeAsync(1000)
      expect(players[0]!.paused).toBe(true)
      expect(fake.pieceRequests).toEqual(['lista', 'pedaço 0', 'pedaço 1'])
      expect(done).toBe(false)

      audio.resume()
      expect(players[0]!.paused).toBe(false)
      players[0]!.end()
      await vi.advanceTimersByTimeAsync(10)
      expect(fake.pieceRequests).toContain('pedaço 2')

      audio.stop()
      const result = await playing
      expect(result.via).toBe('generated')
    })

    it('stop() no meio: não toca o resto', async () => {
      installSpeech([])
      const played = installAudio({ recordings: false })
      const audio = useAudio()

      const result = await audio.playText(7, body, en, { onPiece: () => audio.stop() })

      expect(played).toHaveLength(1)
      expect(result.via).toBe('generated')
    })
  })
})
