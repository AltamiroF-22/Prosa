import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type DOMWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { DeckView } from '@prosa/shared'
import BaralhosPage from '~/pages/baralhos.vue'

/**
 * Tela Baralhos: um baralho por texto, cada card com o sentido e as
 * frases; desmarcar, arquivar e voltar a estudar pelo "⋯". A API é falsa, em memória.
 */
const fake = vi.hoisted(() => {
  const state = {
    archived: [] as number[],
    /** Os cards com o sentido sabido ("já sei"). */
    known: [] as number[],
    unmarked: [] as number[],
  }
  return { state }
})

mockNuxtImport('useReadingApi', () => () => {
  const { state } = fake
  return {
    async decks(): Promise<DeckView[]> {
      return [
        {
          id: 1,
          textId: 7,
          name: 'Remote teams',
          language: 'en',
          cards: [
            {
              card: {
                id: 3,
                state: state.known.includes(3) ? 'sabida' : 'user',
                archived: state.archived.includes(3),
                known: state.known.includes(3),
                reviewCards: 3,
              },
              lexeme: { id: 30, term: 'like', kind: 'word' },
              sense: {
                id: 10,
                partOfSpeech: 'v',
                gloss: 'find enjoyable',
                isOwn: false,
              },
              translation: null,
              occurrences: state.unmarked.includes(70)
                ? []
                : [
                    { id: 70, textId: 7, sentence: 'I like tea.', status: 'resolvida' },
                    { id: 71, textId: 8, sentence: 'We like music.', status: 'resolvida' },
                  ],
            },
            {
              card: { id: 4, state: 'user', archived: false, known: false, reviewCards: 0 },
              lexeme: { id: 40, term: 'rain', kind: 'word' },
              sense: null,
              translation: null,
              occurrences: [{ id: 72, textId: 7, sentence: 'It looks like rain.', status: 'sem_analise' }],
            },
          ],
        },
      ]
    },
    async unmark(occurrenceId: number) {
      state.unmarked.push(occurrenceId)
      return { occurrenceId, card: 'kept' as const }
    },
    async archiveCard(cardId: number) {
      state.archived.push(cardId)
    },
    async forgetCard(cardId: number) {
      state.known = state.known.filter((id) => id !== cardId)
    },
  }
})

/** Abre o "⋯" da ficha e escolhe a ação (o menu sai num portal, fora da página). */
async function more(row: DOMWrapper<Element>, label: string) {
  await row.find('button.more').trigger('keydown', { key: 'Enter' })
  await flushPromises()
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) =>
    element.textContent!.includes(label)
  )
  expect(item, `a ação "${label}" no menu`).toBeTruthy()
  item!.click()
  await flushPromises()
}

describe('Baralhos', () => {
  beforeEach(() => {
    Object.assign(fake.state, { archived: [], known: [], unmarked: [] })
    const session = useSessionStore()
    session.user = { id: 1, fullName: 'Ana', email: 'ana@prosa.test', role: 'member' }
    session.ready = true
    usePreferencesStore().setLanguage('en')
  })

  it('mostra cada card com o sentido e as frases, desmarca e arquiva', async () => {
    const page = await mountSuspended(BaralhosPage)
    await flushPromises()

    expect(page.text()).toContain('Remote teams')
    expect(page.text()).toContain('find enjoyable')
    expect(page.text()).toContain('I like tea.')
    // a frase de outro texto aparece, marcada como de outro texto
    expect(page.text()).toContain('We like music.')
    expect(page.text()).toContain('outro texto')
    expect(page.text()).toContain('sentido a definir')

    const like = () => page.findAll('li.card-row')[0]!
    // arquivar
    await more(like(), 'Arquivar')
    expect(fake.state.archived).toEqual([3])
    expect(like().text()).toContain('arquivado')

    // desmarcar tira só as marcas deste texto
    await more(like(), 'Desmarcar')
    expect(fake.state.unmarked).toEqual([70])
    page.unmount()
  })

  it('o sentido sabido ("já sei") tem o selo e o "Voltar a estudar"', async () => {
    fake.state.known = [3]
    const page = await mountSuspended(BaralhosPage)
    await flushPromises()

    const like = () => page.findAll('li.card-row')[0]!
    const rain = page.findAll('li.card-row')[1]!
    expect(like().text()).toContain('já sei')
    expect(rain.text()).not.toContain('já sei')
    expect(rain.text()).not.toContain('Voltar a estudar')

    // o filtro "Já sei" mostra só as fichas sabidas
    const known = page.findAll('button').find((item) => item.text() === 'Já sei 1')!
    await known.trigger('click')
    expect(page.findAll('li.card-row').map((row) => row.find('.term').text())).toEqual(['like'])
    await page.findAll('button').find((item) => item.text() === 'Todas 2')!.trigger('click')
    expect(page.findAll('li.card-row')).toHaveLength(2)

    await more(like(), 'Voltar a estudar')
    expect(fake.state.known).toEqual([])
    expect(like().text()).not.toContain('já sei')
    page.unmount()
  })
})
