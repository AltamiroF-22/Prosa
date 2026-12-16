import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { AnalyzedToken } from '@prosa/shared'
import ReaderProse from '~/components/ReaderProse.vue'
import ReaderSettings from '~/components/ReaderSettings.vue'

/**
 * O pinyin sobre o texto (VUL-46): o pinyin por caractere no livro, o toque
 * que mostra o escondido (o sinal de dúvida), o "Mostrar pinyin" e as três
 * opções do "Aa". A API do nível é falsa, em memória.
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
  useReaderSettings().reset()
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

/** 我喜欢你。: 我 sem nada sabido, 喜 sabido, 欢 não; 你 sabido. */
const tokens: AnalyzedToken[] = [
  {
    text: '我', start: 0, end: 1, isWord: true, lexemeId: 1, markId: null, state: null,
    chars: [{ char: '我', reading: 'wǒ', hidden: false }],
  },
  {
    text: '喜欢', start: 1, end: 3, isWord: true, lexemeId: 2, markId: null, state: null,
    chars: [
      { char: '喜', reading: 'xǐ', hidden: true },
      { char: '欢', reading: 'huan', hidden: false },
    ],
  },
  {
    text: '你', start: 3, end: 4, isWord: true, lexemeId: 3, markId: null, state: null,
    chars: [{ char: '你', reading: 'nǐ', hidden: true }],
  },
  { text: '。', start: 4, end: 5, isWord: false, lexemeId: null, markId: null, state: null },
]

/** O pinyin à vista, por caractere: "我wǒ 喜· 欢huan…" ("·" = escondido, guardando o lugar). */
function readings(wrapper: { findAll(selector: string): { text(): string; classes(): string[] }[] }) {
  return wrapper.findAll('rt').map((rt) => (rt.classes().includes('esc') ? '·' : rt.text()))
}

function tap(wrapper: Awaited<ReturnType<typeof mountSuspended>>, index: number) {
  const word = wrapper.find(`[data-i="${index}"]`)
  word.element.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }))
  document.dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true }))
}

describe('Pinyin sobre o texto (VUL-46)', () => {
  it('só no que não sei: o pinyin some dos caracteres sabidos, guardando o lugar', async () => {
    const prose = await mount(ReaderProse, { props: { tokens, marks: [], locale: 'zh-CN', readingMode: 'novos' } })
    expect(prose.findAll('ruby')).toHaveLength(4)
    expect(readings(prose)).toEqual(['wǒ', '·', 'huan', '·'])
    // a palavra continua inteira no texto
    expect(prose.find('[data-i="1"]').text()).toContain('喜')
  })

  it('tocar na palavra mostra o pinyin escondido dela e avisa a dúvida, uma vez', async () => {
    const prose = await mount(ReaderProse, { props: { tokens, marks: [], locale: 'zh-CN', readingMode: 'novos' } })
    tap(prose, 1)
    await flushPromises()
    expect(readings(prose)).toEqual(['wǒ', 'xǐ', 'huan', '·'])
    expect(prose.emitted('doubt')).toEqual([[[{ character: '喜', reading: 'xǐ' }]]])
    // e ainda ouve a palavra
    expect(prose.emitted('listen')?.[0]?.[0]).toMatchObject({ text: '喜欢' })

    // de novo, ou numa palavra sem nada escondido: nenhuma dúvida a mais
    tap(prose, 1)
    tap(prose, 0)
    expect(prose.emitted('doubt')).toHaveLength(1)
  })

  it('sempre mostra tudo; nunca não põe pinyin, menos com o "Mostrar pinyin"', async () => {
    const always = await mount(ReaderProse, { props: { tokens, marks: [], locale: 'zh-CN', readingMode: 'sempre' } })
    expect(readings(always)).toEqual(['wǒ', 'xǐ', 'huan', 'nǐ'])
    tap(always, 1)
    expect(always.emitted('doubt')).toBeUndefined()

    const never = await mount(ReaderProse, { props: { tokens, marks: [], locale: 'zh-CN', readingMode: 'nunca' } })
    expect(never.findAll('ruby')).toHaveLength(0)
    expect(never.find('[data-i="1"]').text()).toBe('喜欢')
    await never.setProps({ showAllReadings: true })
    expect(readings(never)).toEqual(['wǒ', 'xǐ', 'huan', 'nǐ'])
  })

  it('o "Aa" tem as três opções: nunca desliga o andaime, sempre fica neste navegador', async () => {
    const settings = await mount(ReaderSettings, { props: { language: 'zh' } })
    await flushPromises()
    const row = settings.find('[data-testid="reading-over-text"]')
    expect(row.text()).toContain('Pinyin sobre o texto')
    const pressed = () => row.find('[aria-pressed="true"]').text()
    // o padrão de quem não respondeu o nível (intermediário): só no que não sei
    expect(pressed()).toBe('Só o novo')

    await row.findAll('button').find((button) => button.text() === 'Sempre')!.trigger('click')
    await flushPromises()
    expect(pressed()).toBe('Sempre')
    expect(useReaderSettings().settings.value.readingAlways).toBe(true)
    expect(fake.current!.calls).toEqual([])

    await row.findAll('button').find((button) => button.text() === 'Nunca')!.trigger('click')
    await flushPromises()
    expect(pressed()).toBe('Nunca')
    expect(fake.current!.calls).toEqual([['zh', { scaffolds: { leitura_no_texto: false } }]])

    await row.findAll('button').find((button) => button.text() === 'Só o novo')!.trigger('click')
    await flushPromises()
    expect(pressed()).toBe('Só o novo')
    expect(useReaderSettings().settings.value.readingAlways).toBe(false)
    expect(fake.current!.calls.at(-1)).toEqual(['zh', { scaffolds: { leitura_no_texto: true } }])
  })

  it('o avançado começa sem pinyin; o inglês não tem a opção', async () => {
    await useLanguageSettingsStore().update('zh', { level: 'avancado' })
    const zh = await mount(ReaderSettings, { props: { language: 'zh' } })
    await flushPromises()
    expect(zh.find('[data-testid="reading-over-text"] [aria-pressed="true"]').text()).toBe('Nunca')

    const en = await mount(ReaderSettings, { props: { language: 'en' } })
    await flushPromises()
    expect(en.find('[data-testid="reading-over-text"]').exists()).toBe(false)
  })
})
