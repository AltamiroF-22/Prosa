import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { AnalyzedToken, TextMark } from '@prosa/shared'
import ReaderProse from '~/components/ReaderProse.vue'
import ReaderSettings from '~/components/ReaderSettings.vue'

/**
 * As palavras em cores alternadas no leitor (VUL-58): a classe `alt` em
 * palavra sim, palavra não, as marcas e a fala por cima, e a opção do "Aa".
 * A API do nível é falsa, em memória.
 */
const fake = vi.hoisted(() => ({
  current: null as null | ReturnType<typeof import('../fakes/languageSettings').fakeLanguageSettings>,
}))

mockNuxtImport('useLanguageSettingsApi', () => () => fake.current!.api)

beforeEach(async () => {
  const { fakeLanguageSettings } = await import('../fakes/languageSettings')
  fake.current = fakeLanguageSettings()
  useLanguageSettingsStore().byLanguage = {}
  usePreferencesStore().setLanguage('zh')
})

const mounted: { unmount(): void }[] = []
const mount: typeof mountSuspended = async (...args) => {
  const wrapper = await mountSuspended(...args)
  mounted.push(wrapper)
  return wrapper
}

afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
})

function word(text: string, start: number, extra: Partial<AnalyzedToken> = {}): AnalyzedToken {
  return {
    text, start, end: start + text.length, isWord: true, lexemeId: null, markId: null, state: null,
    ...extra,
  }
}

function punct(text: string, start: number): AnalyzedToken {
  return { text, start, end: start + text.length, isWord: false, lexemeId: null, markId: null, state: null }
}

/** 我喜欢二十。你 (a conta segue através da pontuação). */
const tokens: AnalyzedToken[] = [
  word('我', 0),
  word('喜欢', 1),
  word('二', 3),
  word('十', 4),
  punct('。', 5),
  word('你', 6, { markId: 7, state: 'user' }),
]

const marks: TextMark[] = [
  { id: 7, start: 6, end: 7, kind: 'word', state: 'user', status: 'resolvida' } as TextMark,
]

/** Quais palavras (pelo texto) levam a segunda tinta. */
function alternated(wrapper: { findAll(selector: string): { text(): string }[] }) {
  return wrapper.findAll('.w.alt').map((span) => span.text())
}

describe('Palavras em cores alternadas (VUL-58)', () => {
  it('alterna palavra sim, palavra não, e segue através da pontuação', async () => {
    const prose = await mount(ReaderProse, { props: { tokens, marks, locale: 'zh-CN', wordColors: true } })
    expect(alternated(prose)).toEqual(['喜欢', '十'])
    // duas palavras de um caractere seguidas ficam com cores diferentes
    expect(prose.find('[data-i="2"]').classes()).not.toContain('alt')
    expect(prose.find('[data-i="3"]').classes()).toContain('alt')
    // a pontuação não leva cor
    expect(prose.findAll('.prose > span:not(.w)').every((span) => !span.classes().includes('alt'))).toBe(true)
    expect(prose.find('.book').classes()).toContain('cores')
  })

  it('a marca e a palavra falada continuam com a classe delas', async () => {
    const prose = await mount(ReaderProse, {
      props: { tokens, marks, locale: 'zh-CN', wordColors: true, spoken: { start: 1, end: 3 } },
    })
    // 你 é a quinta palavra (sem alt) e marcada; 喜欢 é alt e está sendo falada
    expect(prose.find('[data-i="5"]').classes()).toContain('user')
    expect(prose.find('[data-i="1"]').classes()).toEqual(expect.arrayContaining(['alt', 'fala']))
  })

  it('desligar volta a uma cor só, sem mudar o texto nem a página', async () => {
    const prose = await mount(ReaderProse, {
      props: { tokens, marks, locale: 'zh-CN', wordColors: true, page: 0 },
    })
    const before = prose.find('.prose').html().replace(/ alt/g, '')
    await prose.setProps({ wordColors: false })
    expect(alternated(prose)).toEqual([])
    expect(prose.find('.book').classes()).not.toContain('cores')
    expect(prose.find('.prose').html()).toBe(before)
    expect(prose.emitted('update:page')).toBeUndefined()
  })

  it('no "Aa": ligado no iniciante, desliga e grava o andaime', async () => {
    await useLanguageSettingsStore().update('zh', { level: 'iniciante' })
    const settings = await mount(ReaderSettings, { props: { language: 'zh' } })
    await flushPromises()
    const row = settings.find('[data-testid="word-colors"]')
    expect(row.text()).toContain('Palavras em cores alternadas')
    const toggle = row.find('[role="switch"]')
    expect(toggle.attributes('aria-checked')).toBe('true')

    await toggle.trigger('click')
    await flushPromises()
    expect(fake.current!.calls.at(-1)).toEqual(['zh', { scaffolds: { palavras_em_cores: false } }])
    expect(row.find('[role="switch"]').attributes('aria-checked')).toBe('false')
  })

  it('o intermediário começa sem cores; o inglês não tem a opção', async () => {
    const zh = await mount(ReaderSettings, { props: { language: 'zh' } })
    await flushPromises()
    expect(zh.find('[data-testid="word-colors"] [role="switch"]').attributes('aria-checked')).toBe('false')

    const en = await mount(ReaderSettings, { props: { language: 'en' } })
    await flushPromises()
    expect(en.find('[data-testid="word-colors"]').exists()).toBe(false)
  })
})
