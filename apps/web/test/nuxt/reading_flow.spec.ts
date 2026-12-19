import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { FetchError } from 'ofetch'
import {
  getLanguageAdapter,
  sentenceAround,
  textExcerpt,
  textSentences,
  TIPS,
  type MarkView,
  type SourceSummary,
  type TextDifficulty,
  type TextView,
  type TranslationUnavailable,
} from '@prosa/shared'
import EscreverPage from '~/pages/escrever.vue'
import FontesPage from '~/pages/fontes.vue'
import LeitorPage from '~/pages/leitor.vue'

/**
 * Teste de tela do ciclo do leitor: colar um texto em Fontes, abrir no
 * Leitor, ouvir uma palavra com um clique, marcar (pelo menu de ações),
 * escolher o sentido, desmarcar e ver o card na fila. A API é uma versão em memória, sem IA (as marcas ficam "sem
 * análise"); o mesmo fluxo com a API e o banco de verdade está nos testes
 * Japa da API (reading_api.spec.ts e senses_api.spec.ts).
 */
/** Um texto que a pessoa já lê quase todo (a dificuldade da VUL-49). */
const easyText = vi.hoisted(() => (band: TextDifficulty['band'] = 'facil', newPercent = 0): TextDifficulty => ({
  wordCount: 8,
  newWords: Math.round((newPercent / 100) * 8),
  newPercent,
  band,
  level: 'A2',
  levels: [],
}))

const fake = vi.hoisted(() => {
  const state = {
    /** A dificuldade que o aviso ao colar recebe, e os textos que pediram. */
    difficulty: null as TextDifficulty | null,
    difficultyRequests: [] as string[],
    /** Os pedidos de texto no nível (VUL-50) e a falha que a API simula. */
    writeRequests: [] as unknown[],
    writeFails: null as TranslationUnavailable | null,
    sources: [] as { summary: SourceSummary; body: string }[],
    cards: [] as { id: number; term: string; helpReveals: number }[],
    marks: [] as {
      id: number
      textId: number
      start: number
      end: number
      cardId: number
      senseId: number | null
      /** "Já sei": aqui, o card fica sabido com qualquer marca sabida. */
      known: boolean
    }[],
    navigations: [] as unknown[],
    /** Os pedidos de áudio gerado (GET /audio). */
    clips: [] as { text: string; language: string }[],
    /** Os pedidos de tradução da palavra e da frase. */
    translations: [] as { scope: 'palavra' | 'frase'; textId: number; start: number; end: number }[],
    /** Sem IA no servidor: o corpo do 503/429. */
    translationFails: null as TranslationUnavailable | null,
    /** A tradução embaixo de cada frase (VUL-48): os trechos pedidos e as frases já traduzidas. */
    sentenceBatches: [] as { textId: number; start: number; end: number }[],
    translatedSentences: new Set<string>(),
    /** Os pedidos do "Ver a definição" (e do toque na palavra, com `glance`). */
    definitions: [] as { textId: number; start: number; end: number; glance?: boolean }[],
  }
  /** Os sentidos de "trust" no dicionário falso. */
  const senses = [
    { id: 1, gloss: 'have confidence or faith in' },
    { id: 2, gloss: 'a trustworthy state or quality' },
  ]
  /** A API do nível por idioma, em memória (trocada a cada teste). */
  const settings = {
    current: null as null | ReturnType<typeof import('../fakes/languageSettings').fakeLanguageSettings>,
  }
  return { state, senses, settings }
})

mockNuxtImport('useLanguageSettingsApi', () => () => fake.settings.current!.api)

/**
 * As dicas dos primeiros passos (VUL-51), em memória. Os testes partem de
 * quem já viu todas; os da VUL-51 começam do zero.
 */
const tipsFake = vi.hoisted(() => ({
  seen: new Set<string>(),
  dismissed: [] as string[][],
}))
mockNuxtImport('useTipsApi', () => () => ({
  async show() {
    return { seen: [...tipsFake.seen] }
  },
  async dismiss(tips: string[]) {
    tipsFake.dismissed.push(tips)
    tips.forEach((tip) => tipsFake.seen.add(tip))
    return { seen: [...tipsFake.seen] }
  },
}))

/**
 * Os testes partem do avançado, sem andaimes: o clique numa palavra só ouve
 * (VUL-10). O toque com o significado (VUL-47) liga o iniciante no teste.
 */
beforeEach(async () => {
  const { fakeLanguageSettings } = await import('../fakes/languageSettings')
  fake.settings.current = fakeLanguageSettings()
  await fake.settings.current.api.update('en', { level: 'avancado' })
  useLanguageSettingsStore().byLanguage = {}
  tipsFake.seen = new Set(TIPS)
  tipsFake.dismissed = []
  useTipsStore().reset()
})

mockNuxtImport('navigateTo', () => (to: unknown) => {
  fake.state.navigations.push(to)
  return Promise.resolve()
})

mockNuxtImport('useAudioApi', () => () => ({
  async clip(text: string, language: string) {
    fake.state.clips.push({ text, language })
    return { url: `https://arquivos.test/${text}.mp3`, cached: true, provider: 'x' }
  },
}))

/** Os arquivos tocados; `end()` termina um deles. */
const players: { src: string; end: () => void }[] = []

class FakeAudio {
  playbackRate = 1
  private listeners: Record<string, (() => void)[]> = {}
  constructor(public src: string) {
    players.push(this)
  }
  addEventListener(event: string, listener: () => void) {
    ;(this.listeners[event] ??= []).push(listener)
  }
  play() {
    return Promise.resolve()
  }
  pause() {}
  end() {
    this.listeners.ended?.forEach((listener) => listener())
  }
}

mockNuxtImport('useReadingApi', () => () => {
  const { state, senses } = fake
  const en = getLanguageAdapter('en')

  const cardKnown = (cardId: number) =>
    state.marks.some((item) => item.cardId === cardId && item.known)
  const stateOf = (cardId: number) => (cardKnown(cardId) ? ('sabida' as const) : ('user' as const))

  function markView(id: number): MarkView {
    const mark = state.marks.find((item) => item.id === id)!
    const card = state.cards.find((item) => item.id === mark.cardId)!
    const sense = senses.find((item) => item.id === mark.senseId)
    return {
      occurrence: {
        id: mark.id,
        start: mark.start,
        end: mark.end,
        sentence: 'Trust is built slowly.',
        status: sense ? 'resolvida' : 'sem_analise',
        senseChosenBy: sense ? 'usuario' : null,
        known: mark.known,
      },
      sense: sense ? { id: sense.id, partOfSpeech: 'v', gloss: sense.gloss, isOwn: false } : null,
      analysis: null,
      card: {
        id: card.id,
        state: stateOf(card.id),
        helpReveals: card.helpReveals,
        archived: false,
        known: cardKnown(card.id),
      },
      lexeme: {
        id: 100 + card.id,
        term: card.term,
        kind: 'word',
        isOwn: false,
        definitions: ['have confidence or faith in'],
        hasReading: true,
        hasTranslation: true,
      },
    }
  }

  return {
    async listSources() {
      return state.sources.map((source) => source.summary)
    },
    async writeText(request: { language: string; topic: string; length: string }) {
      state.writeRequests.push(request)
      if (state.writeFails) {
        const error = new FetchError('IA indisponível')
        Object.assign(error, { status: 503, data: state.writeFails })
        throw error
      }
      const id = state.sources.length + 1
      const body = 'The cat likes the dog.'
      const summary: SourceSummary = {
        id,
        title: 'My cat',
        kind: 'texto',
        origin: 'ia',
        url: null,
        author: null,
        createdAt: new Date().toISOString(),
        textId: id,
        wordCount: 5,
        coverage: 0,
        progress: 0,
        excerpt: textExcerpt(body),
        difficulty: easyText(),
      }
      state.sources.push({ summary, body })
      return summary
    },
    async sourceDifficulty(_language: string, body: string) {
      state.difficultyRequests.push(body)
      return state.difficulty ?? easyText()
    },
    async createSource(input: { title: string; kind: 'texto'; body: string }) {
      const id = state.sources.length + 1
      const summary: SourceSummary = {
        id,
        title: input.title,
        kind: input.kind,
        origin: 'colado',
        url: null,
        author: null,
        createdAt: new Date().toISOString(),
        textId: id,
        wordCount: en.tokenize(input.body).filter((token) => token.isWord).length,
        coverage: 0,
        progress: 0,
        excerpt: textExcerpt(input.body),
        difficulty: easyText(),
      }
      state.sources.push({ summary, body: input.body })
      return summary
    },
    async getText(textId: number): Promise<TextView> {
      const source = state.sources.find((item) => item.summary.textId === textId)!
      return {
        text: {
          id: textId,
          sourceId: source.summary.id,
          language: 'en',
          title: source.summary.title,
          kind: 'texto',
          url: null,
          author: null,
          body: source.body,
          wordCount: source.summary.wordCount,
          progress: 0,
          coverage: 0,
        },
        tokens: en.tokenize(source.body).map((token) => {
          const mark = state.marks.find(
            (item) => item.textId === textId && item.start === token.start && item.end === token.end
          )
          return {
            ...token,
            lexemeId: null,
            markId: mark?.id ?? null,
            state: mark && token.isWord ? stateOf(mark.cardId) : null,
          }
        }),
        marks: state.marks
          .filter((item) => item.textId === textId)
          .map((item) => ({
            id: item.id,
            cardId: item.cardId,
            start: item.start,
            end: item.end,
            kind: 'word' as const,
            state: stateOf(item.cardId),
            status: item.senseId ? ('resolvida' as const) : ('sem_analise' as const),
          })),
      }
    },
    async mark(textId: number, start: number, end: number, { known = false } = {}): Promise<MarkView> {
      const source = state.sources.find((item) => item.summary.textId === textId)!
      const term = en.normalize(source.body.slice(start, end))
      let card = state.cards.find((item) => item.term === term)
      if (!card) {
        card = { id: state.cards.length + 1, term, helpReveals: 0 }
        state.cards.push(card)
      }
      const id = Math.max(0, ...state.marks.map((item) => item.id)) + 1
      state.marks.push({ id, textId, start, end, cardId: card.id, senseId: null, known })
      return markView(id)
    },
    async setKnown(id: number, known: boolean) {
      const mark = state.marks.find((item) => item.id === id)!
      if (known) mark.known = true
      else state.marks.filter((item) => item.cardId === mark.cardId).forEach((item) => (item.known = false))
      return markView(id)
    },
    async getMark(id: number) {
      return markView(id)
    },
    async unmark(id: number) {
      state.marks = state.marks.filter((item) => item.id !== id)
      return { occurrenceId: id, card: 'deleted' as const }
    },
    async senses(id: number) {
      const mark = state.marks.find((item) => item.id === id)!
      return senses.map((sense) => ({
        id: sense.id,
        partOfSpeech: 'v',
        gloss: sense.gloss,
        isOwn: false,
        reading: null,
        translation: `pt(${sense.gloss})`,
        current: sense.id === mark.senseId,
      }))
    },
    async chooseSense(id: number, senseId: number) {
      state.marks.find((item) => item.id === id)!.senseId = senseId
      return markView(id)
    },
    async reveal(cardId: number, what: 'reading' | 'translation') {
      const card = state.cards.find((item) => item.id === cardId)!
      card.helpReveals++
      return {
        cardId,
        helpReveals: card.helpReveals,
        what,
        readings: what === 'reading' ? [{ reading: '/ˈtɹəst/', isPrimary: true }] : [],
        // o português do sentido primeiro (VUL-45); o inglês, se houver, depois
        translations:
          what === 'translation'
            ? [
                { lang: 'pt' as const, definition: 'confiança' },
                { lang: 'en' as const, definition: 'a trustworthy state or quality' },
              ]
            : [],
        explanations: [],
      }
    },
    /**
     * No dicionário falso, "trust" tem os sentidos do WordNet; "is" está lá
     * sem definição (palavra gramatical); o resto não está.
     */
    async definition(textId: number, start: number, end: number, options: { glance?: boolean } = {}) {
      state.definitions.push(options.glance ? { textId, start, end, glance: true } : { textId, start, end })
      const source = state.sources.find((item) => item.summary.textId === textId)!
      const text = source.body.slice(start, end)
      const known = text.toLowerCase() === 'trust'
      const inDictionary = known || text === 'is'
      return {
        term: { text, start, end },
        lexeme: inDictionary ? { id: 1, term: text.toLowerCase(), kind: 'word' as const, isOwn: false } : null,
        senses: known
          ? [
              { partOfSpeech: 'v', gloss: 'have confidence or faith in' },
              { partOfSpeech: 'n', gloss: 'a trustworthy state or quality' },
            ]
          : [],
        // o toque (VUL-47): "trust" com o IPA, o português do sentido mais comum e outros sentidos
        ...(options.glance
          ? {
              glance: known
                ? { reading: 'ˈtɹəst', meaning: { lang: 'pt' as const, text: 'confiar' }, otherSenses: true }
                : { reading: null, meaning: null, otherSenses: false },
            }
          : {}),
      }
    },
    async translateWord(textId: number, start: number, end: number) {
      state.translations.push({ scope: 'palavra', textId, start, end })
      const source = state.sources.find((item) => item.summary.textId === textId)!
      const term = source.body.slice(start, end)
      const sentence = sentenceAround(en, source.body, start, end)
      return { term: { text: term, start, end }, sentence, translation: `pt(${term})`, cached: false }
    },
    async translateSentence(textId: number, start: number, end: number) {
      state.translations.push({ scope: 'frase', textId, start, end })
      if (state.translationFails) {
        const error = new FetchError('sem IA')
        Object.assign(error, { status: 503, data: state.translationFails })
        throw error
      }
      const source = state.sources.find((item) => item.summary.textId === textId)!
      const sentence = sentenceAround(en, source.body, start, end)
      return { sentence, translation: `em português: ${sentence.text}`, cached: false }
    },
    async sentenceTranslations(textId: number) {
      const source = state.sources.find((item) => item.summary.textId === textId)!
      return { textId, sentences: sentencesOf(source.body), more: false }
    },
    async translateSentences(textId: number, start: number, end: number) {
      state.sentenceBatches.push({ textId, start, end })
      if (state.translationFails) {
        const error = new FetchError('sem IA')
        Object.assign(error, { status: 503, data: state.translationFails })
        throw error
      }
      const source = state.sources.find((item) => item.summary.textId === textId)!
      const inRange = sentencesOf(source.body).filter((item) => item.end > start && item.start < end)
      for (const item of inRange) state.translatedSentences.add(source.body.slice(item.start, item.end))
      return { textId, sentences: sentencesOf(source.body).filter((item) => inRange.some((x) => x.start === item.start)), more: false }
    },
    async saveProgress() {},
  }

  /** As frases do texto, com a tradução das que já foram pedidas. */
  function sentencesOf(body: string) {
    return textSentences(en, body).map(({ start, end }) => {
      const sentence = body.slice(start, end)
      return { start, end, translation: state.translatedSentences.has(sentence) ? `pt: ${sentence}` : null }
    })
  }
})

const BODY = 'People talk a lot.\n\nTrust is built slowly.  '

/** As ações do menu aberto (ele sai num portal, fora da página montada). */
function menuActions() {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) =>
    item.textContent!.trim()
  )
}

async function choose(label: string) {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (element) => element.textContent!.trim() === label
  )!
  item.click()
  await flushPromises()
}

/** Os balões junto da palavra (saem num portal, fora da página montada). */
const definitionPopover = () => document.querySelector<HTMLElement>('[data-testid="definition"]')
const glanceBubble = () => document.querySelector<HTMLElement>('[data-testid="glance"]')
const translationBubble = () => document.querySelector<HTMLElement>('[data-testid="translation"]')
const text = (element: HTMLElement, selector: string) => element.querySelector(selector)?.textContent?.trim()

/** O rótulo do menu aberto: a palavra ou o trecho. */
function menuLabel() {
  return document.querySelector('[role="menu"] [data-slot="label"]')?.textContent?.trim()
}

describe('Fontes → Leitor → fila', () => {
  beforeEach(() => {
    Object.assign(fake.state, {
      sources: [],
      cards: [],
      marks: [],
      navigations: [],
      clips: [],
      translations: [],
      definitions: [],
      translationFails: null,
      sentenceBatches: [],
      translatedSentences: new Set(),
    })
    players.length = 0
    vi.stubGlobal('Audio', FakeAudio)
    // usuária já logada: o middleware de rota deixa passar
    const session = useSessionStore()
    session.user = { id: 1, fullName: 'Ana', email: 'ana@prosa.test', role: 'member' }
    session.ready = true
    usePreferencesStore().setLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('cola um texto, ouve, marca, escolhe o sentido, desmarca, e o card aparece na fila', async () => {
    // 1. Fontes: colar o texto
    const fontes = await mountSuspended(FontesPage, { route: '/fontes' })
    await flushPromises()

    await fontes.find('input[name="title"], input').setValue('Remote teams')
    await fontes.find('textarea').setValue(BODY)
    await fontes.find('form').trigger('submit')
    await flushPromises()

    // o texto vai exatamente como foi colado, e a tela abre o leitor
    expect(fake.state.sources).toHaveLength(1)
    expect(fake.state.sources[0]!.body).toBe(BODY)
    expect(fake.state.navigations).toEqual([{ path: '/leitor', query: { texto: 1 } }])

    // 2. Leitor: o texto aparece separado em palavras
    const leitor = await mountSuspended(LeitorPage, { route: '/leitor?texto=1' })
    await flushPromises()
    expect(leitor.find('h1').text()).toBe('Remote teams')
    const trust = leitor.findAll('.w').find((word) => word.text() === 'Trust')!
    expect(trust.exists()).toBe(true)
    expect(leitor.text()).toContain('Nada marcado ainda')

    // 3. Clique na palavra = ouve a palavra sozinha: não marca e não conta ajuda
    await trust.trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()
    expect(fake.state.marks).toEqual([])
    expect(fake.state.cards).toEqual([])
    expect(fake.state.clips).toEqual([{ text: 'Trust', language: 'en' }])
    expect(players.map((player) => player.src)).toEqual(['https://arquivos.test/Trust.mp3'])
    // enquanto toca, a palavra fica roxa; no fim, volta
    expect(leitor.findAll('.w.fala').map((word) => word.text())).toEqual(['Trust'])
    players[0]!.end()
    await flushPromises()
    expect(leitor.findAll('.w.fala')).toHaveLength(0)
    expect(leitor.text()).toContain('Nada marcado ainda')

    // clicar em outra palavra para a anterior: o roxo passa para ela
    const people = leitor.findAll('.w').find((word) => word.text() === 'People')!
    await trust.trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()
    await people.trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()
    expect(leitor.findAll('.w.fala').map((word) => word.text())).toEqual(['People'])
    players.at(-1)!.end()
    await flushPromises()

    // 3b. O clique direito abre o menu de ações; "Marcar para estudar" marca
    await trust.trigger('contextmenu')
    await flushPromises()
    expect(menuActions()).toEqual(['Marcar para estudar', 'Já sei (neste sentido)', 'Ver a definição', 'Traduzir a palavra', 'Traduzir a frase', 'Shadowing desta frase'])
    expect(fake.state.marks).toEqual([])
    await choose('Marcar para estudar')

    expect(menuActions()).toEqual([])
    expect(fake.state.marks).toMatchObject([
      { textId: 1, start: BODY.indexOf('Trust'), end: BODY.indexOf('Trust') + 5 },
    ])
    const panel = leitor.find('aside')
    expect(panel.text()).toContain('trust')
    expect(panel.text()).toContain('have confidence or faith in')
    expect(panel.text()).toContain('Trust is built slowly.')
    // a pronúncia fica escondida até pedir
    expect(panel.text()).not.toContain('/ˈtɹəst/')
    // e a palavra ganha a cor de "marcada por você"
    expect(leitor.findAll('.w.user').map((word) => word.text())).toEqual(['Trust'])

    // 4. Pedir a pronúncia mostra e conta
    const show = panel.findAll('button').find((button) => button.text().includes('pronúncia'))!
    await show.trigger('click')
    await flushPromises()
    expect(panel.text()).toContain('/ˈtɹəst/')
    expect(fake.state.cards[0]!.helpReveals).toBe(1)

    // 5. O card do sentido existe (vira cards de revisão quando o sentido chega)
    expect(fake.state.cards.map((card) => card.term)).toEqual(['trust'])

    // 6. Sem IA, o sentido fica a definir e o usuário escolhe
    expect(panel.text()).toContain('sentido a definir')
    const chooseButton = panel.findAll('button').find((button) => button.text() === 'escolher o sentido')!
    await chooseButton.trigger('click')
    await flushPromises()
    // cada sentido mostra também o português
    expect(panel.text()).toContain('· pt(a trustworthy state or quality)')
    const option = panel
      .findAll('button')
      .find((button) => button.text().includes('a trustworthy state or quality'))!
    await option.trigger('click')
    await flushPromises()
    expect(panel.text()).toContain('sentido neste texto')
    expect(panel.text()).toContain('escolhido por você')
    // a pronúncia revelada era do outro sentido: some, e o botão volta a "ver"
    expect(panel.text()).not.toContain('/ˈtɹəst/')
    expect(panel.text()).toContain('ver pronúncia')
    expect(panel.text()).toContain('a trustworthy state or quality')

    // 6b. O significado em português vem em destaque; o inglês fica como "em inglês"
    const portuguese = panel.findAll('button').find((button) => button.text().includes('ver em português'))!
    await portuguese.trigger('click')
    await flushPromises()
    expect(panel.find('.revealed b').text()).toBe('confiança')
    expect(panel.find('.revealed').text()).toContain('em inglês')

    // 7. Clicar numa palavra marcada também só ouve; o menu dela abre o painel, sem marcar de novo
    const marked = leitor.findAll('.w').find((word) => word.text() === 'Trust')!
    const clips = fake.state.clips.length
    await marked.trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()
    expect(fake.state.clips).toHaveLength(clips + 1)
    expect(fake.state.marks).toHaveLength(1)
    await marked.trigger('contextmenu')
    await flushPromises()
    expect(menuActions()).toEqual(['Abrir o painel', 'Já sei (neste sentido)', 'Ver a definição', 'Traduzir a palavra', 'Traduzir a frase', 'Shadowing desta frase'])
    await choose('Abrir o painel')
    expect(fake.state.marks).toHaveLength(1)

    // 8. Esc cancela um arrastar no meio
    await people.trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()
    expect(fake.state.marks).toHaveLength(1)

    // 9. Desmarcar tira a marca e o painel
    const unmark = panel.findAll('button').find((button) => button.text() === 'Desmarcar')!
    await unmark.trigger('click')
    await flushPromises()
    expect(fake.state.marks).toEqual([])
    expect(leitor.find('aside').text()).toContain('Nada marcado ainda')
    expect(leitor.findAll('.w.user')).toHaveLength(0)
    // desmontadas, para a página não reagir nos testes seguintes
    leitor.unmount()
    fontes.unmount()
  })
})

describe('Menu de ações do leitor', () => {
  beforeEach(() => {
    Object.assign(fake.state, {
      sources: [],
      cards: [],
      marks: [],
      navigations: [],
      clips: [],
      translations: [],
      definitions: [],
      translationFails: null,
      sentenceBatches: [],
      translatedSentences: new Set(),
    })
    players.length = 0
    vi.stubGlobal('Audio', FakeAudio)
    const session = useSessionStore()
    session.user = { id: 1, fullName: 'Ana', email: 'ana@prosa.test', role: 'member' }
    session.ready = true
    usePreferencesStore().setLanguage('en')
    fake.state.sources.push({
      summary: {
        id: 1,
        title: 'Remote teams',
        kind: 'texto',
        origin: 'colado',
        url: null,
        author: null,
        createdAt: new Date().toISOString(),
        textId: 1,
        wordCount: 8,
        coverage: 0,
        progress: 0,
        excerpt: textExcerpt(BODY),
        difficulty: easyText(),
      },
      body: BODY,
    })
  })

  /** As páginas montadas: desmontadas no fim, para nenhum menu passar ao teste seguinte. */
  const mounted: { unmount: () => void }[] = []

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    mounted.splice(0).forEach((page) => page.unmount())
  })

  async function openReader() {
    const leitor = await mountSuspended(LeitorPage, { route: '/leitor?texto=1' })
    mounted.push(leitor)
    await flushPromises()
    const word = (text: string) => leitor.findAll('.w').find((item) => item.text() === text)!
    return { leitor, word }
  }

  it('Esc fecha o menu sem fazer nada', async () => {
    const { word } = await openReader()
    await word('Trust').trigger('contextmenu')
    await flushPromises()
    expect(menuLabel()).toBe('Trust')
    // a palavra do menu fica realçada enquanto ele está aberto
    expect(word('Trust').classes()).toContain('sel')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(menuActions()).toEqual([])
    expect(word('Trust').classes()).not.toContain('sel')
    expect(fake.state.marks).toEqual([])
    expect(fake.state.clips).toEqual([])
  })

  it('pelo teclado: as setas andam pelas palavras e a tecla de menu (ou Shift+F10) abre o menu', async () => {
    const { leitor, word } = await openReader()
    // o texto é uma parada só do Tab: a primeira palavra
    expect(leitor.findAll('.w[tabindex="0"]').map((item) => item.text())).toEqual(['People'])

    await word('People').trigger('keydown', { key: 'ArrowRight' })
    expect(leitor.findAll('.w[tabindex="0"]').map((item) => item.text())).toEqual(['talk'])

    // Enter ouve, como o clique
    await word('talk').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(fake.state.clips).toEqual([{ text: 'talk', language: 'en' }])

    await word('talk').trigger('keydown', { key: 'ContextMenu' })
    await flushPromises()
    expect(menuLabel()).toBe('talk')
    expect(menuActions()).toEqual(['Marcar para estudar', 'Já sei (neste sentido)', 'Ver a definição', 'Traduzir a palavra', 'Traduzir a frase', 'Shadowing desta frase'])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()

    await word('talk').trigger('keydown', { key: 'F10', shiftKey: true })
    await flushPromises()
    await choose('Marcar para estudar')
    expect(fake.state.marks).toMatchObject([
      { start: BODY.indexOf('talk'), end: BODY.indexOf('talk') + 4 },
    ])
  })

  it('segurar o dedo na palavra abre o menu; mexer o dedo cancela', async () => {
    const { word } = await openReader()
    const hold = () => new Promise((resolve) => setTimeout(resolve, 500))

    // o dedo se mexeu (rolando a página): nada abre
    await word('Trust').trigger('pointerdown', { button: 0, pointerType: 'touch', clientX: 10, clientY: 10 })
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 40 }))
    await hold()
    expect(menuActions()).toEqual([])
    document.dispatchEvent(new Event('pointercancel'))

    // segurou parado: abre o menu, e soltar o dedo não ouve a palavra
    await word('Trust').trigger('pointerdown', { button: 0, pointerType: 'touch', clientX: 10, clientY: 10 })
    await hold()
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()
    expect(menuLabel()).toBe('Trust')
    expect(menuActions()).toEqual(['Marcar para estudar', 'Já sei (neste sentido)', 'Ver a definição', 'Traduzir a palavra', 'Traduzir a frase', 'Shadowing desta frase'])
    expect(fake.state.clips).toEqual([])

    await choose('Marcar para estudar')
    expect(fake.state.marks).toHaveLength(1)
  })

  it('arrastar seleciona o trecho e abre o menu; marcar pelo menu tem o "Desfazer"', async () => {
    const { leitor, word } = await openReader()
    const lot = word('lot').element
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(lot)

    await word('talk').trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 1, clientY: 1 }))
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()

    // não marca direto nem ouve: o menu abre com o trecho, que fica realçado
    expect(fake.state.marks).toEqual([])
    expect(fake.state.clips).toEqual([])
    expect(menuLabel()).toBe('talk a lot')
    expect(leitor.findAll('.w.sel').map((item) => item.text())).toEqual(['talk', 'a', 'lot'])

    await choose('Marcar para estudar')
    expect(fake.state.marks).toMatchObject([
      { start: BODY.indexOf('talk'), end: BODY.indexOf('lot') + 3 },
    ])

    // marcar pelo menu é o mesmo de antes: o aviso com "Desfazer"
    const undo = useToast()
      .toasts.value.flatMap((item) => item.actions ?? [])
      .find((action) => action.label === 'Desfazer')!
    const onClick = undo.onClick as (event: MouseEvent) => void
    onClick(new MouseEvent('click'))
    await flushPromises()
    expect(fake.state.marks).toEqual([])
  })

  it('"Já sei (neste sentido)" pelo menu: a palavra fica sem cor, o painel diz e "Voltar a estudar" desfaz', async () => {
    const { leitor, word } = await openReader()
    await word('Trust').trigger('contextmenu')
    await flushPromises()
    await choose('Já sei (neste sentido)')

    expect(fake.state.marks).toMatchObject([
      { start: BODY.indexOf('Trust'), end: BODY.indexOf('Trust') + 5, known: true },
    ])
    // sabida: azul pastel, no lugar do amarelo de marcada
    expect(word('Trust').classes()).toContain('sabida')
    expect(word('Trust').classes()).not.toContain('user')
    expect(word('Trust').attributes('title')).toBe('Você já sabe esta palavra neste sentido')
    const panel = leitor.find('.mark-item')
    expect(panel.find('.known').text()).toContain('já sei')
    // com o "Desfazer", como marcar
    expect(
      useToast().toasts.value.flatMap((item) => item.actions ?? []).map((action) => action.label)
    ).toContain('Desfazer')

    // no menu, a palavra sabida oferece "Voltar a estudar"
    await word('Trust').trigger('contextmenu')
    await flushPromises()
    expect(menuActions()).toContain('Voltar a estudar')
    await choose('Voltar a estudar')
    expect(fake.state.marks[0]?.known).toBe(false)
    expect(word('Trust').classes()).toContain('user')
    expect(leitor.find('.mark-item .known').exists()).toBe(false)

    // e pelo painel, "Já sei" de novo
    const button = leitor.findAll('.mark-item button').find((item) => item.text() === 'Já sei')!
    await button.trigger('click')
    await flushPromises()
    expect(fake.state.marks[0]?.known).toBe(true)
  })

  it('"Traduzir a frase" mostra a frase em português num balão junto da palavra, sem marcar nem contar ajuda', async () => {
    const { word } = await openReader()
    await word('built').trigger('contextmenu')
    await flushPromises()
    await choose('Traduzir a frase')

    expect(fake.state.translations).toEqual([
      { scope: 'frase', textId: 1, start: BODY.indexOf('built'), end: BODY.indexOf('built') + 5 },
    ])
    const card = translationBubble()!
    expect(text(card, '.lbl')).toBe('Tradução da frase')
    expect(text(card, '.original')).toBe('Trust is built slowly.')
    expect(card.querySelector('.original')!.getAttribute('lang')).toBe('en-US')
    expect(text(card, '.translated')).toBe('em português: Trust is built slowly.')
    // não marca nada e não conta como ajuda
    expect(fake.state.marks).toEqual([])
    expect(fake.state.cards).toEqual([])

    // fechar tira o balão
    card.querySelector<HTMLElement>('button[aria-label="Fechar a tradução"]')!.click()
    await flushPromises()
    expect(translationBubble()).toBeNull()
  })

  it('"Traduzir a palavra" mostra só a palavra em português, com a frase de contexto', async () => {
    const { word } = await openReader()
    await word('built').trigger('contextmenu')
    await flushPromises()
    await choose('Traduzir a palavra')

    expect(fake.state.translations).toEqual([
      { scope: 'palavra', textId: 1, start: BODY.indexOf('built'), end: BODY.indexOf('built') + 5 },
    ])
    const card = translationBubble()!
    expect(text(card, '.lbl')).toBe('Tradução da palavra')
    expect(text(card, '.term')).toBe('built→pt(built)')
    expect(text(card, '.original')).toBe('Trust is built slowly.')
    expect(fake.state.marks).toEqual([])
    expect(fake.state.cards).toEqual([])
  })

  it('num trecho arrastado, a ação vira "Traduzir o trecho"', async () => {
    const { word } = await openReader()
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(word('lot').element)
    await word('talk').trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 1, clientY: 1 }))
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()

    expect(menuActions()).toEqual(['Marcar para estudar', 'Já sei (neste sentido)', 'Ver a definição', 'Traduzir o trecho', 'Traduzir a frase', 'Shadowing desta frase'])
    await choose('Traduzir o trecho')
    expect(text(translationBubble()!, '.lbl')).toBe('Tradução do trecho')
    expect(text(translationBubble()!, '.term')).toBe('talk a lot→pt(talk a lot)')
  })


  it('"Ver a definição" mostra os sentidos com a classe gramatical, sem criar nada', async () => {
    const { word } = await openReader()
    await word('Trust').trigger('contextmenu')
    await flushPromises()
    await choose('Ver a definição')

    expect(fake.state.definitions).toEqual([{ textId: 1, start: BODY.indexOf('Trust'), end: BODY.indexOf('Trust') + 5 }])
    const popover = definitionPopover()!
    expect(popover.querySelector('.term')!.textContent!.trim()).toBe('Trust')
    expect([...popover.querySelectorAll('.senses li')].map((item) => item.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'verbo have confidence or faith in',
      'substantivo a trustworthy state or quality',
    ])
    // nada é gravado: nem marca, nem card, nem tradução
    expect(fake.state.marks).toEqual([])
    expect(fake.state.cards).toEqual([])
    expect(fake.state.translations).toEqual([])

    // Esc fecha sem fazer nada
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(definitionPopover()).toBeNull()
    expect(fake.state.marks).toEqual([])
  })

  it('palavra gramatical (sem definição no WordNet): o popover explica e oferece traduzir', async () => {
    const { word } = await openReader()
    await word('is').trigger('contextmenu')
    await flushPromises()
    await choose('Ver a definição')

    const popover = definitionPopover()!
    expect(popover.querySelector('.none')!.textContent!.trim()).toContain('O dicionário tem esta palavra, mas sem definição')
    const button = [...popover.querySelectorAll('button')].find((item) => item.textContent!.trim() === 'Traduzir a palavra')!
    button.click()
    await flushPromises()

    // a tradução toma o lugar da definição, no mesmo balão
    expect(definitionPopover()).toBeNull()
    const at = BODY.indexOf(' is ') + 1
    expect(fake.state.translations).toEqual([{ scope: 'palavra', textId: 1, start: at, end: at + 2 }])
    expect(text(translationBubble()!, '.term')).toBe('is→pt(is)')
    expect(fake.state.marks).toEqual([])
  })

  it('palavra fora do dicionário: o popover diz e oferece marcar, com o "Desfazer"', async () => {
    const { word } = await openReader()
    await word('slowly').trigger('contextmenu')
    await flushPromises()
    await choose('Ver a definição')

    const popover = definitionPopover()!
    expect(popover.querySelector('.none')!.textContent!.trim()).toBe('O dicionário não tem esta palavra.')
    const button = [...popover.querySelectorAll('button')].find((item) => item.textContent!.trim() === 'Marcar para estudar')!
    button.click()
    await flushPromises()

    expect(fake.state.marks).toHaveLength(1)
    expect(definitionPopover()).toBeNull()
    const toast = useToast().toasts.value.at(-1)!
    expect(toast.title).toBe('Palavra marcada.')
    expect(toast.actions?.[0]?.label).toBe('Desfazer')
  })

  it('as marcadas ficam numa gaveta fechada; o botão, o "Ver" do aviso e o "Abrir o painel" abrem', async () => {
    const { leitor, word } = await openReader()
    const drawer = () => leitor.find('aside.drawer')
    // fechada enquanto se lê, e fora do Tab
    expect(drawer().classes()).not.toContain('open')
    expect(drawer().attributes('inert')).toBeDefined()

    // marcar não abre a gaveta: o aviso tem "Ver"
    await word('Trust').trigger('contextmenu')
    await flushPromises()
    await choose('Marcar para estudar')
    expect(drawer().classes()).not.toContain('open')
    expect(leitor.find('#leitor-marcadas').text()).toContain('1')
    // o aviso mais novo (os de testes anteriores continuam na lista)
    const see = useToast()
      .toasts.value.flatMap((item) => item.actions ?? [])
      .findLast((action) => action.label === 'Ver')!
    ;(see.onClick as (event: MouseEvent) => void)(new MouseEvent('click'))
    await flushPromises()
    expect(drawer().classes()).toContain('open')
    expect(drawer().attributes('inert')).toBeUndefined()
    expect(drawer().text()).toContain('trust')

    // Esc fecha
    await drawer().trigger('keydown', { key: 'Escape' })
    expect(drawer().classes()).not.toContain('open')

    // o botão abre e fecha
    await leitor.find('#leitor-marcadas').trigger('click')
    expect(drawer().classes()).toContain('open')
    await leitor.find('#leitor-marcadas').trigger('click')
    expect(drawer().classes()).not.toContain('open')

    // "Abrir o painel" pelo menu abre a gaveta com a marca
    await word('Trust').trigger('contextmenu')
    await flushPromises()
    await choose('Abrir o painel')
    expect(drawer().classes()).toContain('open')
    // a marca continua uma só (no topo da gaveta)
    expect(drawer().findAll('.mark-item')).toHaveLength(1)
  })

  it('o "Aa" muda a letra, a fonte e as páginas do livro, e fica guardado neste navegador', async () => {
    const { leitor } = await openReader()
    const settingsButton = leitor.find('button[aria-label="Ajustes de leitura"]')
    await settingsButton.trigger('click')
    await flushPromises()
    const panel = document.querySelector<HTMLElement>('[data-testid="reader-settings"]')!
    const button = (label: string) =>
      [...panel.querySelectorAll<HTMLButtonElement>('button')].find(
        (item) => item.textContent!.trim() === label || item.getAttribute('aria-label') === label
      )!

    button('Aumentar a letra').click()
    button('Com serifa').click()
    button('Justificado').click()
    button('Uma').click()
    await flushPromises()

    const book = leitor.find('.book')
    expect(book.attributes('style')).toContain('--escala: 1.1')
    expect(book.attributes('style')).toContain('--colunas: 1')
    expect(book.classes()).toEqual(expect.arrayContaining(['serif', 'justificado']))
    expect(JSON.parse(localStorage.getItem('prosa.leitor.ajustes')!)).toEqual({
      fontScale: 110,
      lineHeight: 'normal',
      font: 'serif',
      align: 'justificado',
      pages: 'uma',
      readingAlways: false,
      translationAlways: false,
    })

    button('Voltar ao padrão').click()
    await flushPromises()
    expect(leitor.find('.book').attributes('style')).toContain('--escala: 1')
    expect(leitor.find('.book').classes()).not.toContain('serif')
  })

  it('um texto curto cabe numa dupla: o virar a página fica desligado e as teclas não fazem nada', async () => {
    const { leitor } = await openReader()
    expect(leitor.find('.pager .lbl').text()).toBe('página 1 de 1')
    expect(leitor.find('button[aria-label="Página anterior"]').attributes('disabled')).toBeDefined()
    expect(leitor.find('button[aria-label="Próxima página"]').attributes('disabled')).toBeDefined()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    await flushPromises()
    expect(leitor.find('.pager .lbl').text()).toBe('página 1 de 1')
    // o progresso continua sendo guardado, mas não aparece no cabeçalho
    expect(leitor.find('[role="progressbar"]').exists()).toBe(false)
  })

  it('sem IA, "Traduzir a frase" avisa o motivo e nada trava', async () => {
    fake.state.translationFails = {
      code: 'nao_configurado',
      message: 'Não há IA configurada para traduzir. Cadastre uma chave em Configurações.',
    }
    const { word } = await openReader()
    await word('Trust').trigger('contextmenu')
    await flushPromises()
    await choose('Traduzir a frase')

    expect(translationBubble()).toBeNull()
    const titles = useToast().toasts.value.map((item) => item.title)
    expect(titles).toContain('Não há IA configurada para traduzir. Cadastre uma chave em Configurações.')

    // o menu continua funcionando
    await word('Trust').trigger('contextmenu')
    await flushPromises()
    await choose('Marcar para estudar')
    expect(fake.state.marks).toHaveLength(1)
  })

  describe('a tradução embaixo de cada frase (VUL-48)', () => {
    const lines = (leitor: { findAll: (selector: string) => { text: () => string }[] }) =>
      leitor.findAll('[data-testid="sentence-translation"]').map((item) => item.text())
    const shown = (leitor: { findAll: (selector: string) => { classes: () => string[] }[] }) =>
      leitor.findAll('.trad-text').map((item) => !item.classes().includes('esc'))

    it('no iniciante: traduz as frases da página, escondidas até tocar em "ver tradução"', async () => {
      await useLanguageSettingsStore().update('en', { level: 'iniciante' })
      const { leitor } = await openReader()

      // uma chamada só, com as frases da página (aqui, o texto inteiro)
      expect(fake.state.sentenceBatches).toEqual([
        { textId: 1, start: 0, end: BODY.indexOf('slowly.') + 7 },
      ])
      expect(leitor.findAll('.trad-text').map((item) => item.text())).toEqual([
        'pt: People talk a lot.',
        'pt: Trust is built slowly.',
      ])
      // escondidas (guardam o lugar), com o "ver tradução" por cima
      expect(shown(leitor)).toEqual([false, false])
      expect(leitor.findAll('.trad-show')).toHaveLength(2)

      await leitor.findAll('.trad-show')[1]!.trigger('click')
      expect(shown(leitor)).toEqual([false, true])

      // T na palavra mostra a da frase dela
      await leitor.findAll('.w').find((item) => item.text() === 'People')!.trigger('keydown', { key: 't' })
      expect(shown(leitor)).toEqual([true, true])

      // não conta como ajuda e não cria nada
      expect(fake.state.cards).toEqual([])
      expect(fake.state.marks).toEqual([])
      expect(fake.state.translations).toEqual([])
    })

    it('"Sempre à mostra" no "Aa" mostra todas, sem tocar', async () => {
      await useLanguageSettingsStore().update('en', { level: 'iniciante' })
      useReaderSettings().settings.value.translationAlways = true
      const { leitor } = await openReader()

      expect(shown(leitor)).toEqual([true, true])
      expect(leitor.findAll('.trad-show')).toHaveLength(0)
      useReaderSettings().reset()
    })

    it('o que já foi traduzido não vai de novo ao servidor', async () => {
      await useLanguageSettingsStore().update('en', { level: 'iniciante' })
      fake.state.translatedSentences.add('People talk a lot.')
      fake.state.translatedSentences.add('Trust is built slowly.')
      const { leitor } = await openReader()

      expect(fake.state.sentenceBatches).toEqual([])
      expect(lines(leitor)).toHaveLength(2)
    })

    it('fora do iniciante (andaime desligado), nada é traduzido', async () => {
      const { leitor } = await openReader()

      expect(fake.state.sentenceBatches).toEqual([])
      expect(lines(leitor)).toEqual([])
    })

    it('sem IA: avisa uma vez e o leitor fica como sempre', async () => {
      await useLanguageSettingsStore().update('en', { level: 'iniciante' })
      fake.state.translationFails = {
        code: 'nao_configurado',
        message: 'Não há IA configurada para traduzir. Cadastre uma chave em Configurações.',
      }
      const { leitor, word } = await openReader()

      expect(fake.state.sentenceBatches).toHaveLength(1)
      expect(lines(leitor)).toEqual([])
      const titles = useToast().toasts.value.map((item) => item.title)
      expect(titles).toContain(
        'A tradução das frases não está disponível: Não há IA configurada para traduzir. Cadastre uma chave em Configurações.'
      )

      // o resto continua funcionando
      await word('Trust').trigger('contextmenu')
      await flushPromises()
      await choose('Marcar para estudar')
      expect(fake.state.marks).toHaveLength(1)
      expect(fake.state.sentenceBatches).toHaveLength(1)
    })

    it('o "Aa" liga e desliga a tradução das frases', async () => {
      const { leitor } = await openReader()
      expect(lines(leitor)).toEqual([])

      await useSentenceTranslation('en').set(true)
      await flushPromises()
      expect(fake.state.sentenceBatches).toHaveLength(1)
      expect(lines(leitor)).toHaveLength(2)

      await useSentenceTranslation('en').set(false)
      await flushPromises()
      expect(lines(leitor)).toEqual([])
    })
  })

  describe('tocar na palavra mostra a leitura e o significado (VUL-47)', () => {
    async function beginner() {
      await useLanguageSettingsStore().update('en', { level: 'iniciante' })
    }

    async function tap(element: { trigger: (event: string, init?: object) => Promise<void> }) {
      await element.trigger('pointerdown', { button: 0 })
      document.dispatchEvent(new Event('pointerup'))
      await flushPromises()
    }

    it('no iniciante, um toque ouve e abre o balão, sem menu e sem criar nada', async () => {
      await beginner()
      const { word } = await openReader()
      await tap(word('Trust'))

      // ouve a palavra
      expect(fake.state.clips.map((clip) => clip.text)).toEqual(['Trust'])
      // e mostra a leitura e o significado, sem abrir o menu
      expect(menuActions()).toEqual([])
      const at = BODY.indexOf('Trust')
      expect(fake.state.definitions).toEqual([{ textId: 1, start: at, end: at + 5, glance: true }])
      const bubble = glanceBubble()!
      expect(text(bubble, '.term .reading')).toBe('ˈtɹəst')
      expect(text(bubble, '.meaning')).toBe('confiar')
      // não escolhe o sentido da frase: só avisa
      expect(bubble.querySelector('.others')!.textContent!.replace(/\s+/g, ' ')).toContain('Tem outros sentidos')
      const buttons = [...bubble.querySelectorAll('button')].map((item) => item.textContent!.trim())
      expect(buttons).toEqual(expect.arrayContaining(['Marcar para estudar', 'Traduzir a frase', 'Mais', 'Traduzir a palavra']))
      // só lê
      expect(fake.state.marks).toEqual([])
      expect(fake.state.cards).toEqual([])
      expect(fake.state.translations).toEqual([])

      // Esc fecha
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushPromises()
      expect(glanceBubble()).toBeNull()
    })

    it('do balão: traduzir a frase, marcar e "Mais" (o menu de sempre)', async () => {
      await beginner()
      const { word } = await openReader()
      const button = (label: string) =>
        [...glanceBubble()!.querySelectorAll('button')].find((item) => item.textContent!.trim() === label)!

      await tap(word('Trust'))
      button('Traduzir a frase').click()
      await flushPromises()
      expect(fake.state.translations.map((item) => item.scope)).toEqual(['frase'])
      expect(translationBubble()).not.toBeNull()

      await tap(word('Trust'))
      button('Mais').click()
      await flushPromises()
      expect(glanceBubble()).toBeNull()
      expect(menuLabel()).toBe('Trust')
      expect(menuActions()).toContain('Ver a definição')
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushPromises()

      await tap(word('Trust'))
      button('Marcar para estudar').click()
      await flushPromises()
      expect(fake.state.marks).toHaveLength(1)
      expect(glanceBubble()).toBeNull()
    })

    it('pelo teclado: Enter na palavra ouve e mostra o mesmo balão', async () => {
      await beginner()
      const { word } = await openReader()
      await word('Trust').trigger('keydown', { key: 'Enter' })
      await flushPromises()

      expect(fake.state.clips.map((clip) => clip.text)).toEqual(['Trust'])
      expect(text(glanceBubble()!, '.meaning')).toBe('confiar')
    })

    it('palavra sem significado no dicionário: o balão diz e oferece traduzir a palavra', async () => {
      await beginner()
      const { word } = await openReader()
      await tap(word('is'))

      const bubble = glanceBubble()!
      expect(text(bubble, '.none')).toBe('O dicionário não tem o significado desta palavra.')
      expect(bubble.querySelector('.others')!.textContent).toContain('Traduzir a palavra')
    })

    it('fora do iniciante (andaime desligado), o clique continua só ouvindo', async () => {
      const { word } = await openReader()
      await tap(word('Trust'))

      expect(fake.state.clips.map((clip) => clip.text)).toEqual(['Trust'])
      expect(fake.state.definitions).toEqual([])
      expect(glanceBubble()).toBeNull()
    })
  })

  describe('os primeiros passos (VUL-51)', () => {
    beforeEach(() => {
      tipsFake.seen = new Set()
      useTipsStore().reset()
    })

    const tipText = (leitor: Awaited<ReturnType<typeof openReader>>['leitor']) =>
      leitor.find('.tip p').exists() ? leitor.find('.tip p').text() : null
    const tipButton = (leitor: Awaited<ReturnType<typeof openReader>>['leitor'], label: string) =>
      leitor.findAll('.tip button, .tip a').find((button) => button.text() === label)!

    it('uma dica de cada vez: tocar, marcar e, depois da primeira marca, a Revisão', async () => {
      const { leitor, word } = await openReader()
      expect(tipText(leitor)).toBe('Toque numa palavra para ouvir.')

      // fazer o que a dica diz a dá por vista
      await word('Trust').trigger('pointerdown', { button: 0 })
      document.dispatchEvent(new Event('pointerup'))
      await flushPromises()
      expect(tipText(leitor)).toContain('segure o dedo nela ou clique com o botão direito')
      expect(tipsFake.dismissed).toEqual([['tocar_palavra']])

      await word('Trust').trigger('contextmenu')
      await flushPromises()
      await choose('Marcar para estudar')
      expect(tipText(leitor)).toContain('vai virar exercício na Revisão')
      expect(tipButton(leitor, 'Ver a Revisão').attributes('href')).toBe('/revisao')
      expect(tipsFake.dismissed).toEqual([['tocar_palavra'], ['marcar']])

      await tipButton(leitor, 'Entendi').trigger('click')
      await flushPromises()
      expect(tipText(leitor)).toBeNull()
      expect(tipsFake.seen).toEqual(new Set(TIPS))
    })

    it('com o significado ao tocar, a primeira dica diz isso', async () => {
      await fake.settings.current!.api.update('en', { level: 'iniciante' })
      const { leitor } = await openReader()
      expect(tipText(leitor)).toBe('Toque numa palavra para ouvir e ver o significado.')
    })

    it('pular as dicas: nenhuma volta, nem em outra abertura', async () => {
      const first = await openReader()
      await tipButton(first.leitor, 'Pular as dicas').trigger('click')
      await flushPromises()
      expect(tipText(first.leitor)).toBeNull()
      expect(tipsFake.dismissed).toEqual([['tocar_palavra', 'marcar', 'primeira_marca']])
      first.leitor.unmount()

      // outro aparelho: o que vale é o servidor
      useTipsStore().reset()
      const again = await openReader()
      expect(tipText(again.leitor)).toBeNull()
    })

    it('enquanto não sabe o que a pessoa já viu, não mostra nada', async () => {
      tipsFake.seen = new Set(TIPS)
      const { leitor } = await openReader()
      expect(tipText(leitor)).toBeNull()
    })
  })
})

describe('Dificuldade ao colar (VUL-49)', () => {
  /** Passa a espera de quem cola (600 ms) com o relógio de verdade: o mountSuspended não anda com o falso. */
  const pause = () => new Promise((resolve) => setTimeout(resolve, 700))

  beforeEach(() => {
    Object.assign(fake.state, { sources: [], navigations: [], difficulty: null, difficultyRequests: [] })
    usePreferencesStore().setLanguage('en')
  })

  it('antes de salvar, avisa quantas palavras são novas; salva do mesmo jeito', async () => {
    await fake.settings.current!.api.update('en', { level: 'iniciante' })
    fake.state.difficulty = easyText('dificil', 62)

    const fontes = await mountSuspended(FontesPage, { route: '/fontes' })
    await fontes.find('textarea').setValue('People')
    await fontes.find('textarea').setValue(BODY)
    // espera parar de colar: um pedido só, com o texto final
    await pause()
    await flushPromises()

    expect(fake.state.difficultyRequests).toEqual([BODY])
    const warning = fontes.find('p.difficulty')
    expect(warning.classes()).toContain('dificil')
    expect(warning.text()).toContain('Este texto tem 62% de palavras novas para você. Para começar, o ideal é até ~10%.')
    expect(warning.text()).toContain('Nível do texto: A2')

    // é só um aviso
    await fontes.find('input').setValue('Remote teams')
    await fontes.find('form').trigger('submit')
    await flushPromises()
    expect(fake.state.sources).toHaveLength(1)
    fontes.unmount()
  })

  it('no ponto, só informa; sem texto, nada', async () => {
    fake.state.difficulty = easyText('no_ponto', 6)

    const fontes = await mountSuspended(FontesPage, { route: '/fontes' })
    await fontes.find('textarea').setValue('   ')
    await pause()
    expect(fake.state.difficultyRequests).toEqual([])
    expect(fontes.find('p.difficulty').exists()).toBe(false)

    await fontes.find('textarea').setValue(BODY)
    await pause()
    await flushPromises()
    expect(fontes.find('p.difficulty').text()).toContain('No ponto para você: 6% de palavras novas para você.')
    fontes.unmount()
  })
})

describe('Escrever um texto para mim (VUL-50)', () => {
  beforeEach(async () => {
    Object.assign(fake.state, { sources: [], navigations: [], writeRequests: [], writeFails: null })
    usePreferencesStore().setLanguage('en')
    await fake.settings.current!.api.update('en', { level: 'iniciante' })
  })

  it('o iniciante escolhe o tema e o tamanho, e o texto abre no leitor', async () => {
    const page = await mountSuspended(EscreverPage, { route: '/escrever' })
    await flushPromises()

    // o nível dela e o do dicionário que a IA usa
    expect(page.text()).toContain('Iniciante · A1')

    await page.findAll('button.topic').find((button) => button.text() === 'Comida')!.trigger('click')
    await page.findAll('button').find((button) => button.text().startsWith('Médio'))!.trigger('click')
    await page.find('form').trigger('submit')
    await flushPromises()

    expect(fake.state.writeRequests).toEqual([{ language: 'en', topic: 'comida', length: 'medio' }])
    expect(fake.state.navigations).toEqual([{ path: '/leitor', query: { texto: 1 } }])
    page.unmount()
  })

  it('sem IA, avisa e oferece colar', async () => {
    fake.state.writeFails = { code: 'nao_configurado', message: 'Não há IA configurada para escrever.' }
    const page = await mountSuspended(EscreverPage, { route: '/escrever' })
    await page.find('form').trigger('submit')
    await flushPromises()

    expect(page.find('[role="alert"]').text()).toContain('Não há IA configurada para escrever.')
    expect(page.find('a[href="/fontes"]').exists()).toBe(true)
    expect(fake.state.navigations).toEqual([])
    page.unmount()
  })

  it('na estante, o texto da IA vem marcado, e a estante vazia oferece pedir um', async () => {
    const empty = await mountSuspended(LeitorPage, { route: '/leitor' })
    await flushPromises()
    expect(empty.find('.first a[href="/escrever"]').text()).toContain('Escrever um texto para mim')
    empty.unmount()

    await useReadingApi().writeText({ language: 'en', topic: 'surpresa', length: 'curto' })
    const leitor = await mountSuspended(LeitorPage, { route: '/leitor' })
    await flushPromises()
    expect(leitor.find('.library .text-card .lbl').text()).toBe('texto · escrito pela IA')
    leitor.unmount()
  })
})

describe('Estante do leitor (VUL-24)', () => {
  const source = (
    id: number,
    title: string,
    progress = 0,
    difficulty: TextDifficulty = easyText()
  ): { summary: SourceSummary; body: string } => ({
    summary: {
      id,
      title,
      kind: 'texto',
      origin: 'colado',
      url: null,
      author: id === 1 ? 'Ana Autora' : null,
      createdAt: new Date().toISOString(),
      textId: id,
      wordCount: 8,
      coverage: 0,
      progress,
      excerpt: textExcerpt(BODY),
      difficulty,
    },
    body: BODY,
  })

  beforeEach(() => {
    Object.assign(fake.state, {
      sources: [],
      cards: [],
      marks: [],
      navigations: [],
      clips: [],
      translations: [],
      definitions: [],
      translationFails: null,
      sentenceBatches: [],
      translatedSentences: new Set(),
    })
    const session = useSessionStore()
    session.user = { id: 1, fullName: 'Ana', email: 'ana@prosa.test', role: 'member' }
    session.ready = true
    usePreferencesStore().setLanguage('en')
    localStorage.removeItem('prosa.leitor.ultimo')
  })

  const mounted: { unmount: () => void }[] = []
  afterEach(() => {
    mounted.splice(0).forEach((page) => page.unmount())
    localStorage.removeItem('prosa.leitor.ultimo')
  })

  it('sem texto escolhido, o leitor mostra a estante, e não abre o último lido', async () => {
    fake.state.sources.push(source(1, 'Remote teams', 40), source(2, 'Coffee talk'))
    localStorage.setItem('prosa.leitor.ultimo', '1')

    const leitor = await mountSuspended(LeitorPage, { route: '/leitor' })
    mounted.push(leitor)
    await flushPromises()

    // nenhum texto aberto: nada de palavras nem de livro
    expect(leitor.findAll('.w')).toHaveLength(0)
    expect(leitor.text()).toContain('Continuar lendo')

    // um cartão por texto (os começados primeiro), cada um abrindo o seu no leitor
    const books = leitor.findAll('.library .text-card:not(.text-new)')
    expect(books.map((book) => book.find('.text-title').text())).toEqual(['Remote teams', 'Coffee talk'])
    expect(books[0]!.attributes('href')).toBe('/leitor?texto=1')
    expect(books[1]!.attributes('href')).toBe('/leitor?texto=2')
    // o começo do texto, sem o "lido"
    expect(books[0]!.find('.text-excerpt').text()).toBe('People talk a lot. Trust is built slowly.')
    expect(books[0]!.text()).not.toContain('lido')

    // o último lido fica em destaque
    expect(leitor.find('.continue').text()).toContain('Continuar lendo')
    expect(leitor.find('.continue h2').text()).toBe('Remote teams')

    // o "+" no fim: pedir um texto no nível (VUL-50) ou colar
    expect(leitor.findAll('.text-new').map((card) => card.attributes('href'))).toEqual(['/escrever', '/fontes'])

    // o filtro mostra só os não começados
    await leitor.findAll('button').find((button) => button.text() === 'Para ler 1')!.trigger('click')
    expect(leitor.findAll('.library .text-card:not(.text-new)').map((book) => book.find('.text-title').text()))
      .toEqual(['Coffee talk'])
  })

  it('cada cartão tem o selo da dificuldade, e os novos no ponto vêm primeiro (VUL-49)', async () => {
    fake.state.sources.push(
      source(1, 'Hard one', 0, easyText('dificil', 40)),
      source(2, 'Easy one', 0, easyText('facil', 0)),
      source(3, 'Just right', 0, easyText('no_ponto', 6)),
      source(4, 'Reading', 30, easyText('dificil', 25))
    )

    const leitor = await mountSuspended(LeitorPage, { route: '/leitor' })
    mounted.push(leitor)
    await flushPromises()

    const books = leitor.findAll('.library .text-card:not(.text-new)')
    // o começado primeiro; entre os novos, no ponto, fácil e difícil
    expect(books.map((book) => book.find('.text-title').text()))
      .toEqual(['Reading', 'Just right', 'Easy one', 'Hard one'])
    expect(books.map((book) => book.find('.difficulty').text()))
      .toEqual(['difícil', 'no ponto', 'fácil', 'difícil'])
    expect(books[1]!.find('.text-words').text()).toContain('94% conhecidas · A2')
    expect(books[1]!.attributes('title')).toBe('8 palavras · 6% novas para você')
  })

  it('estante vazia: leva a Fontes para colar o primeiro texto', async () => {
    const leitor = await mountSuspended(LeitorPage, { route: '/leitor' })
    mounted.push(leitor)
    await flushPromises()

    expect(leitor.text()).toContain('Nada na estante ainda')
    expect(leitor.find('a[href="/fontes"]').exists()).toBe(true)
    expect(leitor.find('.continue').exists()).toBe(false)
  })
})
