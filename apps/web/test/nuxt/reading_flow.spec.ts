import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { getLanguageAdapter, type MarkView, type SourceSummary, type TextView } from '@prosa/shared'
import FontesPage from '~/pages/fontes.vue'
import LeitorPage from '~/pages/leitor.vue'

/**
 * Teste de tela do ciclo da etapa 2: colar um texto em Fontes, abrir no
 * Leitor, marcar uma palavra e ver o card na fila. A API é uma versão em
 * memória (o mesmo fluxo com a API e o banco de verdade está nos testes
 * Japa da API, em reading_api.spec.ts).
 */
const fake = vi.hoisted(() => {
  const state = {
    sources: [] as { summary: SourceSummary; body: string }[],
    cards: [] as { id: number; term: string; helpReveals: number }[],
    marks: [] as { textId: number; start: number; end: number }[],
    navigations: [] as unknown[],
  }
  return { state }
})

mockNuxtImport('navigateTo', () => (to: unknown) => {
  fake.state.navigations.push(to)
  return Promise.resolve()
})

mockNuxtImport('useReadingApi', () => () => {
  const { state } = fake
  const en = getLanguageAdapter('en')

  return {
    async listSources() {
      return state.sources.map((source) => source.summary)
    },
    async createSource(input: { title: string; kind: 'texto'; body: string }) {
      const id = state.sources.length + 1
      const summary: SourceSummary = {
        id,
        title: input.title,
        kind: input.kind,
        url: null,
        author: null,
        createdAt: new Date().toISOString(),
        textId: id,
        wordCount: en.tokenize(input.body).filter((token) => token.isWord).length,
        coverage: 0,
        progress: 0,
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
          const card = state.cards.find((item) => item.term === en.normalize(token.text))
          return {
            ...token,
            lexemeId: null,
            cardId: card?.id ?? null,
            state: card && token.isWord ? ('user' as const) : null,
          }
        }),
        marks: [],
      }
    },
    async mark(textId: number, start: number, end: number): Promise<MarkView> {
      const source = state.sources.find((item) => item.summary.textId === textId)!
      const term = en.normalize(source.body.slice(start, end))
      let card = state.cards.find((item) => item.term === term)
      if (!card) {
        card = { id: state.cards.length + 1, term, helpReveals: 0 }
        state.cards.push(card)
      }
      state.marks.push({ textId, start, end })
      return {
        occurrence: { id: state.marks.length, start, end, sentence: 'Trust is built slowly.' },
        card: { id: card.id, step: 1, state: 'user', helpReveals: card.helpReveals },
        lexeme: {
          id: 100 + card.id,
          term,
          kind: 'word',
          isOwn: false,
          definitions: ['have confidence or faith in'],
          hasReading: true,
          hasTranslation: true,
        },
      }
    },
    async reveal(cardId: number, what: 'reading' | 'translation') {
      const card = state.cards.find((item) => item.id === cardId)!
      card.helpReveals++
      return {
        cardId,
        helpReveals: card.helpReveals,
        what,
        readings: what === 'reading' ? [{ reading: '/ˈtɹəst/', isPrimary: true }] : [],
        translations: [],
      }
    },
    async saveProgress() {},
    async queue() {
      return state.cards.map((card) => ({
        reason: 'new' as const,
        card: { id: card.id, lexeme: { term: card.term } },
      }))
    },
  }
})

const BODY = 'People talk a lot.\n\nTrust is built slowly.  '

describe('Fontes → Leitor → fila', () => {
  beforeEach(() => {
    Object.assign(fake.state, { sources: [], cards: [], marks: [], navigations: [] })
    // usuária já logada: o middleware de rota deixa passar
    const session = useSessionStore()
    session.user = { id: 1, fullName: 'Ana', email: 'ana@prosa.test', role: 'member' }
    session.ready = true
    usePreferencesStore().setLanguage('en')
  })

  it('cola um texto, marca uma palavra no leitor e o card aparece na fila', async () => {
    // 1. Fontes: colar o texto
    const fontes = await mountSuspended(FontesPage, { route: '/fontes' })
    await flushPromises()
    expect(fontes.text()).toContain('Nada na estante ainda')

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

    // 3. Clique na palavra = marca
    await trust.trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()

    expect(fake.state.marks).toEqual([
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

    // 5. O card está na fila do dia
    const queue = await useReadingApi().queue('en')
    expect(queue.map((item) => item.card.lexeme.term)).toEqual(['trust'])
  })
})
