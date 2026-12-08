import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { getLanguageAdapter, type AnalyzedToken, type SpokenWord, type TextAudioPieceView } from '@prosa/shared'
import { wordAt } from '~/composables/useReadAloud'
import ReaderProse from '~/components/ReaderProse.vue'

/**
 * O destaque da palavra falada no "Ouvir tudo": qual palavra (wordAt), o
 * estado do botão (useReadAloud, com o useAudio simulado) e o destaque no
 * texto (ReaderProse).
 */
const en = getLanguageAdapter('en')

const words: SpokenWord[] = [
  { start: 0, end: 5, t0: 0.1, t1: 0.4 },
  { start: 6, end: 11, t0: 0.5, t1: 0.9 },
  { start: 12, end: 15, t0: 1.2, t1: 1.5 },
]

describe('wordAt: a palavra falada num instante', () => {
  it('a última que já começou; antes da primeira, nenhuma', () => {
    expect(wordAt(words, 0)).toBeNull()
    expect(wordAt(words, 0.1)).toBe(words[0])
    expect(wordAt(words, 0.7)).toBe(words[1])
    // entre duas palavras, fica na anterior (não pisca)
    expect(wordAt(words, 1)).toBe(words[1])
    expect(wordAt(words, 9)).toBe(words[2])
    expect(wordAt([], 1)).toBeNull()
  })
})

const fake = vi.hoisted(() => ({
  calls: [] as string[],
  /** O áudio do pedaço que "toca": o teste muda o currentTime. */
  player: { currentTime: 0, ended: false },
  finish: null as null | (() => void),
}))

mockNuxtImport('useAudio', () => () => ({
  playText(_textId: number, _body: string, _adapter: unknown, options: { onPiece?: (piece: TextAudioPieceView, player: unknown) => void }) {
    fake.calls.push('playText')
    options.onPiece?.({ words } as TextAudioPieceView, fake.player)
    return new Promise((resolve) => {
      fake.finish = () => resolve({ via: 'generated', reason: null, browser: null })
    })
  },
  pause: () => fake.calls.push('pause'),
  resume: () => fake.calls.push('resume'),
  stop: () => fake.calls.push('stop'),
  notice: () => null,
}))

describe('useReadAloud', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => setTimeout(callback, 16) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    fake.calls.length = 0
    fake.player.currentTime = 0
    fake.player.ended = false
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('acompanha o tempo do áudio; pausar mantém o destaque; no fim, apaga', async () => {
    const reader = useReadAloud()
    const done = reader.start(7, 'Hello world and', en)

    expect(reader.status.value).toBe('tocando')
    fake.player.currentTime = 0.6
    await vi.advanceTimersByTimeAsync(20)
    expect(reader.spoken.value).toEqual({ start: 6, end: 11 })

    reader.pause()
    expect(reader.status.value).toBe('pausado')
    await vi.advanceTimersByTimeAsync(100)
    expect(reader.spoken.value).toEqual({ start: 6, end: 11 })

    reader.resume()
    fake.player.currentTime = 1.3
    await vi.advanceTimersByTimeAsync(20)
    expect(reader.status.value).toBe('tocando')
    expect(reader.spoken.value).toEqual({ start: 12, end: 15 })

    fake.finish?.()
    await done
    expect(reader.status.value).toBe('parado')
    expect(reader.spoken.value).toBeNull()
    expect(fake.calls).toEqual(['stop', 'playText', 'pause', 'resume'])
  })

  it('o pedaço que acabou não deixa palavra destacada', async () => {
    const reader = useReadAloud()
    void reader.start(7, 'Hello world and', en)

    fake.player.currentTime = 0.2
    await vi.advanceTimersByTimeAsync(20)
    expect(reader.spoken.value).not.toBeNull()

    fake.player.ended = true
    await vi.advanceTimersByTimeAsync(20)
    expect(reader.spoken.value).toBeNull()
    reader.stop()
  })

  it('parar: para o áudio e apaga o destaque, e o fim da leitura antiga não mexe na nova', async () => {
    const reader = useReadAloud()
    const first = reader.start(7, 'Hello world and', en)
    const finishFirst = fake.finish

    reader.stop()
    expect(reader.status.value).toBe('parado')
    expect(reader.spoken.value).toBeNull()

    void reader.start(7, 'Hello world and', en)
    finishFirst?.()
    await first
    expect(reader.status.value).toBe('tocando')
    reader.stop()
  })
})

describe('ReaderProse: a palavra falada', () => {
  const tokens: AnalyzedToken[] = [
    { text: 'Hello', start: 0, end: 5, isWord: true, state: 'user', markId: 1 },
    { text: ' ', start: 5, end: 6, isWord: false, state: null, markId: null },
    { text: 'world', start: 6, end: 11, isWord: true, state: null, markId: null },
  ] as AnalyzedToken[]

  it('ganha o verde pastel, e a palavra marcada continua marcada', async () => {
    const prose = await mountSuspended(ReaderProse, {
      props: { tokens, marks: [], locale: 'en-US', spoken: { start: 0, end: 5 } },
    })

    const spoken = prose.findAll('.w.fala')
    expect(spoken.map((item) => item.text())).toEqual(['Hello'])
    expect(spoken[0]!.classes()).toContain('user')

    await prose.setProps({ spoken: { start: 6, end: 11 } })
    expect(prose.findAll('.w.fala').map((item) => item.text())).toEqual(['world'])

    await prose.setProps({ spoken: null })
    expect(prose.findAll('.w.fala')).toHaveLength(0)
  })
})
