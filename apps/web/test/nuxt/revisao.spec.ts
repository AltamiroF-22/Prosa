import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { ExerciseView, ReviewItem } from '@prosa/shared'
import RevisaoPage from '~/pages/revisao.vue'
import { shortInterval, waitMessage } from '~/utils/review'

/**
 * Tela Revisão: a fila do dia, o exercício do degrau de cada card, conferir,
 * virar e responder (também pelas teclas). A API e o áudio são falsos.
 */
const fake = vi.hoisted(() => {
  const state = {
    answers: [] as { cardId: number; body: Record<string, unknown> }[],
    reveals: [] as { cardId: number; what: string }[],
    played: [] as string[],
  }
  return { state }
})

function item(id: number, step: 1 | 3, term: string, sentence: string): ReviewItem {
  const start = sentence.indexOf(term)
  return {
    reason: 'due',
    card: { id, step, state: 2, reps: 3, lapses: 2, helpReveals: 1 },
    lexeme: { id: id * 10, term, kind: 'word' },
    sense: { id: id * 100, partOfSpeech: 'adj', gloss: 'unwilling', isOwn: false },
    reading: '/rɪˈlʌktənt/',
    sentence: { text: sentence, start, end: start + term.length },
    deck: 'Notas da semana',
    intervals: { limpo: 11 * 24 * 60, travei: 4 * 24 * 60, nao_lembrei: 10 },
  }
}

const EXERCISES: Record<number, ExerciseView> = {
  1: {
    id: 4,
    kind: 'traducao',
    source: 'ia',
    instruction: 'Escreva em inglês',
    prompt: 'Ela deu uma resposta minuciosa.',
    audio: null,
    reference: 'She gave a thorough answer.',
    hideTerm: false,
  },
  2: {
    id: 5,
    kind: 'transformacao',
    source: 'ia',
    instruction: 'Reescreva no NEGATIVO',
    prompt: 'The team was reluctant to change.',
    audio: null,
    reference: 'The team was not reluctant to change.',
    hideTerm: false,
  },
}

mockNuxtImport('useReadingApi', () => () => ({
  async review() {
    return {
      language: 'en',
      items: [
        item(1, 1, 'thorough', 'She gave a thorough answer.'),
        item(2, 3, 'reluctant', 'The team was reluctant to change the process.'),
      ],
    }
  },
  async exercises(cardIds: number[]) {
    return cardIds.map((cardId) => ({ cardId, exercise: EXERCISES[cardId]! }))
  },
  async answer(cardId: number, body: Record<string, unknown>) {
    fake.state.answers.push({ cardId, body })
  },
  async reveal(cardId: number, what: string) {
    fake.state.reveals.push({ cardId, what })
    return {
      cardId,
      helpReveals: 2,
      what,
      readings: [],
      translations: [{ lang: 'pt', definition: 'relutante' }],
      explanations: [],
    }
  },
}))

mockNuxtImport('useAudio', () => () => ({
  async play(text: string) {
    fake.state.played.push(text)
    return { via: 'generated', reason: null, browser: null }
  },
  async playWord(text: string) {
    fake.state.played.push(text)
    return { via: 'generated', reason: null, browser: null }
  },
  stop() {},
  notice: () => null,
}))

const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }))

describe('Revisão', () => {
  beforeEach(() => {
    Object.assign(fake.state, { answers: [], reveals: [], played: [] })
    const session = useSessionStore()
    session.user = { id: 1, fullName: 'Ana', email: 'ana@prosa.test', role: 'member' }
    session.ready = true
    usePreferencesStore().setLanguage('en')
  })

  it('traduz, confere a transformação, responde pelas teclas e encerra a fila', async () => {
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()

    // card 1, degrau 1: a frase de origem em português, para escrever em inglês
    expect(page.find('[data-testid="rev-pos"]').text()).toBe('1 / 2')
    expect(page.text()).toContain('degrau 1 · tradução da frase de origem')
    expect(page.text()).toContain('Escreva em inglês')
    expect(page.text()).toContain('Ela deu uma resposta minuciosa.')
    expect(page.text()).toContain('Notas da semana · travou 2× · pediu ajuda 1×')
    expect(page.text()).not.toContain('/rɪˈlʌktənt/')

    await page.find('#rev-in').setValue('She gave a thorough answer')
    press('Enter')
    await flushPromises()
    expect(page.find('[data-testid="rev-typed"]').classes()).toContain('ok')
    expect(page.text()).toContain('/rɪˈlʌktənt/')
    // a referência é a própria frase de origem: ela não aparece duas vezes
    expect(page.find('.origin').exists()).toBe(false)
    expect(page.find('a[href^="https://youglish.com/pronounce/thorough"]').exists()).toBe(true)

    press('1')
    await flushPromises()
    expect(fake.state.answers[0]).toMatchObject({
      cardId: 1,
      body: { answer: 'limpo', typed: 'She gave a thorough answer', helpUsed: false },
    })

    // card 2, degrau 3: escreve, pede ajuda (conta) e confere com a referência
    expect(page.find('[data-testid="rev-pos"]').text()).toBe('2 / 2')
    expect(page.text()).toContain('Reescreva no NEGATIVO')
    await page.find('#rev-in').setValue('The team was not reluctant to change')

    const helpButton = page.findAll('button').find((button) => button.text() === 'Pedir tradução')!
    await helpButton.trigger('click')
    await flushPromises()
    expect(fake.state.reveals).toEqual([{ cardId: 2, what: 'translation' }])
    expect(page.find('[data-testid="rev-help"]').text()).toBe('relutante')

    const check = page.findAll('button').find((button) => button.text().startsWith('Conferir'))!
    await check.trigger('click')
    await flushPromises()
    expect(page.find('[data-testid="rev-typed"]').classes()).toContain('ok')
    expect(page.find('[data-testid="rev-reference"]').text()).toBe(
      'The team was not reluctant to change.'
    )

    // ouvir a referência sai pelo useAudio (áudio gerado no servidor)
    const listen = page.findAll('button').find((button) => button.text() === 'Ouvir a referência')!
    await listen.trigger('click')
    expect(fake.state.played).toEqual(['The team was not reluctant to change.'])

    const stuck = page.findAll('button').find((button) => button.text().startsWith('Travei'))!
    await stuck.trigger('click')
    await flushPromises()
    expect(fake.state.answers[1]).toMatchObject({
      cardId: 2,
      body: { answer: 'travei', typed: 'The team was not reluctant to change', helpUsed: true },
    })

    expect(page.text()).toContain('Fila encerrada')
    expect(page.text()).toContain('2 de 2')
    expect(page.text()).toContain('1 saiu limpa. As outras voltam antes.')
  })

  it('formata o intervalo', () => {
    expect(shortInterval(10)).toBe('10 min')
    expect(shortInterval(5 * 60)).toBe('5 h')
    expect(shortInterval(4 * 24 * 60)).toBe('4 d')
    expect(waitMessage(1)).toBe('Volta em 1 minuto')
    expect(waitMessage(24 * 60)).toBe('Volta amanhã')
    expect(waitMessage(11 * 24 * 60)).toBe('Volta em 11 dias')
    expect(waitMessage(65 * 24 * 60)).toBe('Volta em 2 meses')
  })
})
