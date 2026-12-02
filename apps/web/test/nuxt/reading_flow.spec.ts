import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { getLanguageAdapter, type MarkView, type SourceSummary, type TextView } from '@prosa/shared'
import FontesPage from '~/pages/fontes.vue'
import LeitorPage from '~/pages/leitor.vue'

/**
 * Teste de tela do ciclo do leitor: colar um texto em Fontes, abrir no
 * Leitor, marcar uma palavra, escolher o sentido, desmarcar e ver o card
 * na fila. A API é uma versão em memória, sem IA (as marcas ficam "sem
 * análise"); o mesmo fluxo com a API e o banco de verdade está nos testes
 * Japa da API (reading_api.spec.ts e senses_api.spec.ts).
 */
const fake = vi.hoisted(() => {
  const state = {
    sources: [] as { summary: SourceSummary; body: string }[],
    cards: [] as { id: number; term: string; helpReveals: number }[],
    marks: [] as {
      id: number
      textId: number
      start: number
      end: number
      cardId: number
      senseId: number | null
    }[],
    navigations: [] as unknown[],
  }
  /** Os sentidos de "trust" no dicionário falso. */
  const senses = [
    { id: 1, gloss: 'have confidence or faith in' },
    { id: 2, gloss: 'a trustworthy state or quality' },
  ]
  return { state, senses }
})

mockNuxtImport('navigateTo', () => (to: unknown) => {
  fake.state.navigations.push(to)
  return Promise.resolve()
})

mockNuxtImport('useReadingApi', () => () => {
  const { state, senses } = fake
  const en = getLanguageAdapter('en')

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
      },
      sense: sense ? { id: sense.id, partOfSpeech: 'v', gloss: sense.gloss, isOwn: false } : null,
      analysis: null,
      card: { id: card.id, step: 1, state: 'user', helpReveals: card.helpReveals, archived: false },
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
          const mark = state.marks.find(
            (item) => item.textId === textId && item.start === token.start && item.end === token.end
          )
          return {
            ...token,
            lexemeId: null,
            markId: mark?.id ?? null,
            state: mark && token.isWord ? ('user' as const) : null,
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
            state: 'user' as const,
            status: item.senseId ? ('resolvida' as const) : ('sem_analise' as const),
          })),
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
      const id = Math.max(0, ...state.marks.map((item) => item.id)) + 1
      state.marks.push({ id, textId, start, end, cardId: card.id, senseId: null })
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
        translation: null,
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
        translations: [],
        explanations: [],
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

  it('cola um texto, marca, escolhe o sentido, desmarca, e o card aparece na fila', async () => {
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

    // 5. O card está na fila do dia
    const queue = await useReadingApi().queue('en')
    expect(queue.map((item) => item.card.lexeme.term)).toEqual(['trust'])

    // 6. Sem IA, o sentido fica a definir e o usuário escolhe
    expect(panel.text()).toContain('sentido a definir')
    const chooseButton = panel.findAll('button').find((button) => button.text() === 'escolher o sentido')!
    await chooseButton.trigger('click')
    await flushPromises()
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

    // 7. Clicar na marca abre o painel (não marca de novo)
    const marked = leitor.findAll('.w').find((word) => word.text() === 'Trust')!
    await marked.trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new Event('pointerup'))
    await flushPromises()
    expect(fake.state.marks).toHaveLength(1)

    // 8. Esc cancela um arrastar no meio
    const people = leitor.findAll('.w').find((word) => word.text() === 'People')!
    await people.trigger('pointerdown', { button: 0 })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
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
  })
})
