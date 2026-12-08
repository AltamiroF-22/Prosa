import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { DeckView } from '@prosa/shared'
import BaralhosPage from '~/pages/baralhos.vue'

/**
 * Tela Baralhos: um baralho por texto, cada card com o sentido e as
 * frases; trocar sentido, desmarcar e arquivar. A API é falsa, em memória.
 */
const fake = vi.hoisted(() => {
  const state = {
    archived: [] as number[],
    /** Os cards com o sentido sabido ("já sei"). */
    known: [] as number[],
    unmarked: [] as number[],
    chosen: [] as { occurrenceId: number; senseId: number }[],
    senseOf: new Map<number, { id: number; gloss: string }>(),
  }
  const senses = [
    { id: 10, gloss: 'find enjoyable' },
    { id: 11, gloss: 'resembling or similar' },
  ]
  return { state, senses }
})

mockNuxtImport('useReadingApi', () => () => {
  const { state, senses } = fake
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
                step: 1,
                state: state.known.includes(3) ? 'sabida' : 'user',
                archived: state.archived.includes(3),
                known: state.known.includes(3),
                reps: 0,
              },
              lexeme: { id: 30, term: 'like', kind: 'word' },
              sense: {
                id: state.senseOf.get(3)?.id ?? 10,
                partOfSpeech: 'v',
                gloss: state.senseOf.get(3)?.gloss ?? 'find enjoyable',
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
              card: { id: 4, step: 1, state: 'user', archived: false, known: false, reps: 0 },
              lexeme: { id: 40, term: 'rain', kind: 'word' },
              sense: null,
              translation: null,
              occurrences: [{ id: 72, textId: 7, sentence: 'It looks like rain.', status: 'sem_analise' }],
            },
          ],
        },
      ]
    },
    async senses() {
      return senses.map((sense) => ({
        ...sense,
        partOfSpeech: 'v',
        isOwn: false,
        reading: null,
        translation: null,
        current: sense.id === (state.senseOf.get(3)?.id ?? 10),
      }))
    },
    async chooseSense(occurrenceId: number, senseId: number) {
      state.chosen.push({ occurrenceId, senseId })
      state.senseOf.set(3, senses.find((sense) => sense.id === senseId)!)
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

describe('Baralhos', () => {
  beforeEach(() => {
    Object.assign(fake.state, { archived: [], known: [], unmarked: [], chosen: [], senseOf: new Map() })
    const session = useSessionStore()
    session.user = { id: 1, fullName: 'Ana', email: 'ana@prosa.test', role: 'member' }
    session.ready = true
    usePreferencesStore().setLanguage('en')
  })

  it('mostra cada card com o sentido e as frases, e troca o sentido, desmarca e arquiva', async () => {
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
    const button = (label: string) =>
      like()
        .findAll('button')
        .find((item) => item.text().includes(label))!

    // trocar sentido: só a marca deste texto (70) muda
    await button('Trocar sentido').trigger('click')
    await flushPromises()
    await button('resembling or similar').trigger('click')
    await flushPromises()
    expect(fake.state.chosen).toEqual([{ occurrenceId: 70, senseId: 11 }])
    expect(like().text()).toContain('resembling or similar')

    // arquivar
    await button('Arquivar').trigger('click')
    await flushPromises()
    expect(fake.state.archived).toEqual([3])
    expect(like().text()).toContain('arquivado')

    // desmarcar tira só as marcas deste texto
    await button('Desmarcar').trigger('click')
    await flushPromises()
    expect(fake.state.unmarked).toEqual([70])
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

    const back = like()
      .findAll('button')
      .find((item) => item.text().includes('Voltar a estudar'))!
    await back.trigger('click')
    await flushPromises()
    expect(fake.state.known).toEqual([])
    expect(like().text()).not.toContain('já sei')
  })
})
