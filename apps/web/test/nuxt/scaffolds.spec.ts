import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { getLanguageAdapter } from '@prosa/shared'
import LevelQuestion from '~/components/LevelQuestion.vue'
import LanguageLevel from '~/components/LanguageLevel.vue'

/**
 * O nível por idioma e os andaimes (VUL-44): o `useScaffolds`, a pergunta
 * da primeira vez e o nível em Configurações. A API é falsa, em memória.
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

/** Desmonta no fim de cada teste, ou o que ficou aberto passa para o seguinte. */
const mounted: { unmount(): void }[] = []
const mount: typeof mountSuspended = async (...args) => {
  const wrapper = await mountSuspended(...args)
  mounted.push(wrapper)
  return wrapper
}

afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
})

/** Mostra os andaimes que o useScaffolds diz estarem ligados. */
const Probe = defineComponent({
  setup() {
    const scaffolds = useScaffolds()
    return () =>
      h('p', [
        scaffolds.ready.value ? 'pronto' : 'carregando',
        ` nivel=${scaffolds.level.value ?? '-'}`,
        ` pinyin=${scaffolds.isOn('leitura_no_texto')}`,
        ` pecas=${scaffolds.isOn('pecas')}`,
      ])
  },
})

describe('useScaffolds', () => {
  it('sem nível, valem os padrões do intermediário; o iniciante liga tudo', async () => {
    const probe = await mount(Probe)
    await flushPromises()
    expect(probe.text()).toBe('pronto nivel=- pinyin=true pecas=false')

    await useLanguageSettingsStore().update('zh', { level: 'iniciante' })
    await flushPromises()
    expect(probe.text()).toBe('pronto nivel=iniciante pinyin=true pecas=true')
  })

  it('segue o idioma ativo, e o inglês não tem pinyin', async () => {
    fake.current!.rows.en = { level: 'iniciante', newPerDay: null, choices: {} }
    const probe = await mount(Probe)
    await flushPromises()

    usePreferencesStore().setLanguage('en')
    await flushPromises()
    expect(probe.text()).toBe('pronto nivel=iniciante pinyin=false pecas=true')
  })
})

describe('A pergunta da primeira vez', () => {
  it('pergunta quanto a pessoa sabe e guarda o nível do idioma', async () => {
    await mount(LevelQuestion)
    await flushPromises()

    expect(document.body.textContent).toContain('Quanto você já sabe de chinês?')
    const button = [...document.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === 'Leio textos simples'
    )
    button!.click()
    await flushPromises()

    expect(fake.current!.calls).toEqual([['zh', { level: 'intermediario' }]])
    expect(useLanguageSettingsStore().byLanguage.zh?.level).toBe('intermediario')
  })

  it('não pergunta de novo quem já tem nível', async () => {
    fake.current!.rows.zh = { level: 'avancado', newPerDay: null, choices: {} }
    await mount(LevelQuestion)
    await flushPromises()

    expect(document.body.textContent).not.toContain('Quanto você já sabe')
  })
})

describe('O nível em Configurações', () => {
  it('troca o nível e liga um andaime à mão', async () => {
    const card = await mount(LanguageLevel, {
      props: { adapter: getLanguageAdapter('zh') },
    })
    await flushPromises()

    expect(card.text()).toContain('Pinyin sobre o texto')
    expect(card.text()).toContain('Responder em pinyin')
    expect(card.text()).toContain('valem os padrões do intermediário')

    card.findComponent({ name: 'URadioGroup' }).vm.$emit('update:modelValue', 'avancado')
    await flushPromises()
    expect(useLanguageSettingsStore().byLanguage.zh?.newPerDay).toBe(8)
    expect(useLanguageSettingsStore().byLanguage.zh?.scaffolds.pecas).toBe(false)

    const switches = card.findAllComponents({ name: 'USwitch' })
    const pecas = switches.find((item) => item.props('label') === 'Peças para montar a frase')!
    pecas.vm.$emit('update:modelValue', true)
    await flushPromises()

    expect(fake.current!.calls.at(-1)).toEqual(['zh', { scaffolds: { pecas: true } }])
    expect(useLanguageSettingsStore().byLanguage.zh?.scaffolds.pecas).toBe(true)
    expect(card.text()).toContain('escolhido por você')
  })

  it('no inglês, não oferece o que só vale para o pinyin', async () => {
    const card = await mount(LanguageLevel, {
      props: { adapter: getLanguageAdapter('en') },
    })
    await flushPromises()

    expect(card.text()).not.toContain('sobre o texto')
    expect(card.text()).not.toContain('Responder em')
    expect(card.text()).toContain('Peças para montar a frase')
  })
})
