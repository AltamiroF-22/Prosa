import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { effectScope } from 'vue'
import { getLanguageAdapter, type AnalyzedToken, type SpeechPiece } from '@prosa/shared'
import {
  MAX_TAKE_MS,
  sentenceIndexAt,
  takeWindowMs,
  useShadowing,
} from '~/composables/useShadowing'
import ReaderProse from '~/components/ReaderProse.vue'

/**
 * O shadowing do leitor (VUL-13): a sequência ouvir → repetir → comparar →
 * escolher, com a voz, o microfone e a API simulados.
 */
const en = getLanguageAdapter('en')
const BODY = 'I like tea. She likes coffee.\nBye.'
const SENTENCES: SpeechPiece[] = [
  { start: 0, end: 11, paragraph: 0 },
  { start: 12, end: 29, paragraph: 0 },
  { start: 30, end: 34, paragraph: 1 },
]

const fake = vi.hoisted(() => ({
  /** O que aconteceu, em ordem. */
  log: [] as string[],
  /** Termina o som que toca agora. */
  endSound: null as null | (() => void),
  /** Termina a gravação que está aberta (o tempo acabou ou "Terminei"). */
  endTake: null as null | (() => void),
  windows: [] as number[],
  mic: true,
  url: null as string | null,
}))

mockNuxtImport('useAudio', () => () => ({
  playSentence(_textId: number, index: number, text: string, _adapter: unknown, options: { slow?: boolean; onEnd?: () => void }) {
    fake.log.push(`voz ${index}${options.slow ? ' lenta' : ''}: ${text}`)
    fake.endSound = () => {
      fake.endSound = null
      options.onEnd?.()
    }
    return Promise.resolve({ via: 'generated', reason: null, browser: null })
  },
  playLocal(src: string, options: { onEnd?: () => void }) {
    fake.log.push(`gravação ${src}`)
    fake.endSound = () => {
      fake.endSound = null
      options.onEnd?.()
    }
    return Promise.resolve({ via: 'recording', reason: null, browser: null })
  },
  stop() {
    const end = fake.endSound
    fake.endSound = null
    end?.()
  },
  notice: () => null,
}))

mockNuxtImport('useAudioApi', () => () => ({
  textSentences: async () => ({ textId: 7, pieces: SENTENCES }),
}))

mockNuxtImport('useRecorder', () => () => {
  const url = ref<string | null>(null)
  let n = 0
  return {
    url,
    recording: ref(false),
    async start(maxMs: number) {
      if (!fake.mic) return null
      fake.windows.push(maxMs)
      fake.log.push('grava')
      let resolve!: (value: string | null) => void
      const done = new Promise<string | null>((r) => (resolve = r))
      fake.endTake = () => {
        fake.endTake = null
        url.value = `blob:${++n}`
        resolve(url.value)
      }
      return { done }
    },
    stop: () => fake.endTake?.(),
    cancel() {
      fake.endTake = null
    },
    clear() {
      url.value = null
    },
  }
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup() {
  const scope = effectScope()
  const shadowing = scope.run(() => useShadowing())!
  return { shadowing, scope }
}

describe('o tempo para repetir e a frase de uma posição', () => {
  it('proporcional à frase, entre 3 s e o máximo', () => {
    expect(takeWindowMs(0)).toBe(3000)
    expect(takeWindowMs(4000)).toBe(7500)
    expect(takeWindowMs(60_000)).toBe(MAX_TAKE_MS)
  })

  it('a frase que contém a posição, ou a seguinte (entre frases)', () => {
    expect(sentenceIndexAt(SENTENCES, 0)).toBe(0)
    expect(sentenceIndexAt(SENTENCES, 11)).toBe(1)
    expect(sentenceIndexAt(SENTENCES, 20)).toBe(1)
    expect(sentenceIndexAt(SENTENCES, 33)).toBe(2)
    expect(sentenceIndexAt(SENTENCES, 99)).toBe(2)
  })
})

describe('useShadowing', () => {
  beforeEach(() => {
    Object.assign(fake, { log: [], endSound: null, endTake: null, windows: [], mic: true })
  })

  it('eco: ouve a frase inteira, grava, compara a voz e a gravação, e espera a escolha', async () => {
    const { shadowing, scope } = setup()

    await shadowing.open(7, BODY, en)
    await flush()
    expect(shadowing.phase.value).toBe('ouvindo')
    expect(shadowing.sentence.value).toEqual(SENTENCES[0])
    expect(fake.log).toEqual(['voz 0: I like tea.'])

    fake.endSound!()
    await flush()
    expect(shadowing.phase.value).toBe('gravando')
    expect(fake.windows).toHaveLength(1)

    // "Terminei"
    shadowing.finishTake()
    await flush()
    expect(shadowing.phase.value).toBe('comparando')
    fake.endSound!()
    await flush()
    fake.endSound!()
    await flush()

    expect(fake.log).toEqual(['voz 0: I like tea.', 'grava', 'voz 0: I like tea.', 'gravação blob:1'])
    expect(shadowing.phase.value).toBe('escolha')
    expect(shadowing.takes.value).toEqual({ 0: 1 })
    expect(shadowing.hasTake.value).toBe(true)
    scope.stop()
  })

  it('segue para a próxima, repete devagar e começa de qualquer frase', async () => {
    const { shadowing, scope } = setup()
    await shadowing.open(7, BODY, en, 15)
    await flush()
    expect(shadowing.index.value).toBe(1)

    void shadowing.next()
    await flush()
    expect(shadowing.index.value).toBe(2)
    expect(fake.log.at(-1)).toBe('voz 2: Bye.')

    shadowing.slow.value = true
    void shadowing.repeat()
    await flush()
    expect(fake.log.at(-1)).toBe('voz 2 lenta: Bye.')
    scope.stop()
  })

  it('"Mais devagar" vale na hora: a frase recomeça lenta, e volta ao normal do mesmo jeito', async () => {
    const { shadowing, scope } = setup()
    await shadowing.open(7, BODY, en)
    await flush()
    fake.endSound!()
    await flush()
    shadowing.finishTake()
    await flush()
    fake.endSound!()
    await flush()
    fake.endSound!()
    await flush()
    expect(shadowing.phase.value).toBe('escolha')

    shadowing.toggleSlow()
    await flush()
    expect(shadowing.slow.value).toBe(true)
    expect(shadowing.phase.value).toBe('ouvindo')
    expect(fake.log.at(-1)).toBe('voz 0 lenta: I like tea.')

    // no meio da voz também: recomeça na velocidade normal
    shadowing.toggleSlow()
    await flush()
    expect(fake.log.at(-1)).toBe('voz 0: I like tea.')
    scope.stop()
  })

  it('sombra: a gravação começa antes da voz', async () => {
    const { shadowing, scope } = setup()
    shadowing.mode.value = 'sombra'

    await shadowing.open(7, BODY, en)
    await flush()
    expect(fake.log).toEqual(['grava', 'voz 0: I like tea.'])
    expect(shadowing.phase.value).toBe('ouvindo')

    fake.endSound!()
    await flush()
    expect(shadowing.phase.value).toBe('gravando')
    shadowing.finishTake()
    await flush()
    expect(shadowing.phase.value).toBe('comparando')
    scope.stop()
  })

  it('sem microfone: segue só ouvindo, sem travar', async () => {
    fake.mic = false
    const { shadowing, scope } = setup()

    await shadowing.open(7, BODY, en)
    await flush()
    fake.endSound!()
    await flush()

    expect(shadowing.phase.value).toBe('escolha')
    expect(shadowing.noMic.value).toBe(true)
    expect(shadowing.takes.value).toEqual({})
    scope.stop()
  })

  it('sair para a voz e a gravação, e volta ao parado', async () => {
    const { shadowing, scope } = setup()
    await shadowing.open(7, BODY, en)
    await flush()

    shadowing.stop()
    await flush()

    expect(shadowing.phase.value).toBe('parado')
    expect(shadowing.sentence.value).toBeNull()
    expect(fake.log).toEqual(['voz 0: I like tea.'])
    scope.stop()
  })
})

describe('ReaderProse no shadowing', () => {
  const tokens: AnalyzedToken[] = [
    { text: 'I', start: 0, end: 1, isWord: true },
    { text: ' ', start: 1, end: 2, isWord: false },
    { text: 'like', start: 2, end: 6, isWord: true },
    { text: '. ', start: 6, end: 8, isWord: false },
    { text: 'Bye', start: 8, end: 11, isWord: true },
  ].map((token) => ({ ...token, lexemeId: null, markId: null, state: null }) as unknown as AnalyzedToken)

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('apaga o que está fora da frase em treino', async () => {
    const wrapper = await mountSuspended(ReaderProse, {
      props: { tokens, marks: [], locale: 'en-US', focus: { start: 0, end: 7 } },
    })

    const faded = wrapper.findAll('.fora').map((span) => span.text())
    expect(faded).toEqual(['Bye'])
    wrapper.unmount()
  })

  it('o menu da palavra começa o shadowing daquela frase', async () => {
    const wrapper = await mountSuspended(ReaderProse, {
      props: { tokens, marks: [], locale: 'en-US' },
    })

    await wrapper.find('[data-i="4"]').trigger('contextmenu')
    await flush()
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) =>
      element.textContent?.includes('Shadowing desta frase')
    )
    expect(item).toBeTruthy()
    item!.click()
    await flush()

    expect(wrapper.emitted('shadow')).toEqual([[{ start: 8, end: 11 }]])
    wrapper.unmount()
  })
})
