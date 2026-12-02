import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { AudioSettingsView } from '@prosa/shared'
import ConfiguracoesPage from '~/pages/configuracoes.vue'

/** Tela Configurações: cadastrar, trocar e remover a chave da ElevenLabs (BYOK). */
const fake = vi.hoisted(() => {
  const empty = () => ({
    elevenlabs: { hasKey: false, last4: null, updatedAt: null },
    appKeyAvailable: true,
    appKeyUsedToday: 120,
    appKeyDailyLimit: 5000,
    maxTextChars: 500,
  })
  return { empty, settings: empty() as AudioSettingsView, saved: [] as string[] }
})

mockNuxtImport('useAudioApi', () => () => ({
  async settings() {
    return fake.settings
  },
  async saveKey(_provider: string, apiKey: string) {
    fake.saved.push(apiKey)
    fake.settings = {
      ...fake.settings,
      elevenlabs: { hasKey: true, last4: apiKey.slice(-4), updatedAt: '2026-03-10T15:00:00Z' },
    }
    return fake.settings
  },
  async deleteKey() {
    fake.settings = fake.empty()
    return fake.settings
  },
}))

describe('Configurações: chave de voz', () => {
  beforeEach(() => {
    fake.settings = fake.empty()
    fake.saved = []
  })

  it('sem chave: mostra o limite do app e o gasto de hoje', async () => {
    const page = await mountSuspended(ConfiguracoesPage)
    await flushPromises()

    expect(page.text()).toContain('5.000')
    expect(page.text()).toContain('120')
    expect(page.find('input[type="password"]').exists()).toBe(true)
  })

  it('salva a chave e depois só mostra os 4 últimos caracteres', async () => {
    const page = await mountSuspended(ConfiguracoesPage)
    await flushPromises()

    await page.find('input[type="password"]').setValue('sk_minha_chave_9876')
    await page.find('form').trigger('submit')
    await flushPromises()

    expect(fake.saved).toEqual(['sk_minha_chave_9876'])
    expect(page.text()).toContain('•••• 9876')
    expect(page.html()).not.toContain('sk_minha_chave')
    expect(page.find('input[type="password"]').exists()).toBe(false)

    const remove = page.findAll('button').find((button) => button.text() === 'Remover')
    await remove!.trigger('click')
    await flushPromises()

    expect(page.find('input[type="password"]').exists()).toBe(true)
  })
})
