import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { AudioSettingsView, AudioVoicesView, LanguageCode, VoiceRef } from '@prosa/shared'
import ConfiguracoesPage from '~/pages/configuracoes.vue'
import VoiceChoice from '~/components/VoiceChoice.vue'

/**
 * Tela Configurações: a chave da ElevenLabs (BYOK) e a voz de cada idioma.
 * A API de áudio é simulada.
 */
const fake = vi.hoisted(() => {
  const empty = () => ({
    elevenlabs: { hasKey: false, last4: null, updatedAt: null },
    appKeyAvailable: true,
    appKeyUsedToday: 120,
    appKeyDailyLimit: 5000,
    maxTextChars: 500,
  })
  return {
    empty,
    settings: empty() as AudioSettingsView,
    saved: [] as string[],
    chosen: {} as Record<string, { id: string; name: string } | null>,
    voiceCalls: [] as string[],
    clips: [] as { text: string; language: string; voice?: VoiceRef }[],
  }
})

function voicesView(language: LanguageCode): AudioVoicesView {
  const own = fake.settings.elevenlabs.hasKey
  return {
    language,
    provider: 'elevenlabs',
    keyOwner: own ? 'user' : 'app',
    voices: [
      { id: 'sarah', name: 'Sarah', gender: 'female', accent: 'american', fit: 'outra' },
      { id: `nativa-${language}`, name: 'Mei', gender: 'female', accent: 'standard', fit: 'nativa' },
      ...(own ? [{ id: 'minha', name: 'Minha voz', gender: null, accent: null, fit: 'nativa' as const }] : []),
    ],
    selected: fake.chosen[language] ?? null,
    defaultVoiceId: 'sarah',
    error: null,
  }
}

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
  async voices(language: LanguageCode) {
    fake.voiceCalls.push(language)
    return voicesView(language)
  },
  async saveVoice(language: LanguageCode, voiceId: string) {
    const voice = voicesView(language).voices.find((item) => item.id === voiceId)!
    fake.chosen[language] = { id: voice.id, name: voice.name }
    return voicesView(language)
  },
  async resetVoice(language: LanguageCode) {
    fake.chosen[language] = null
    return voicesView(language)
  },
  async clip(text: string, language: string, voice?: VoiceRef) {
    fake.clips.push({ text, language, voice })
    return { url: 'https://arquivos.test/amostra.mp3', cached: false, provider: 'elevenlabs' }
  },
}))

beforeEach(() => {
  fake.settings = fake.empty()
  fake.saved = []
  fake.chosen = {}
  fake.voiceCalls = []
  fake.clips = []
})

describe('Configurações: chave de voz', () => {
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

describe('Configurações: voz de cada idioma', () => {
  it('mostra um seletor por idioma, com a conta de onde vêm as vozes', async () => {
    const page = await mountSuspended(ConfiguracoesPage)
    await flushPromises()

    expect(fake.voiceCalls.sort()).toEqual(['en', 'zh'])
    expect(page.findAllComponents(VoiceChoice)).toHaveLength(2)
    expect(page.text()).toContain('Vozes da conta do app')
  })

  it('trocar a chave recarrega as vozes, agora da conta do usuário', async () => {
    const page = await mountSuspended(ConfiguracoesPage)
    await flushPromises()
    fake.voiceCalls = []

    await page.find('input[type="password"]').setValue('sk_minha_chave_9876')
    await page.find('form').trigger('submit')
    await flushPromises()

    expect(fake.voiceCalls.sort()).toEqual(['en', 'zh'])
    expect(page.text()).toContain('Vozes da sua conta da ElevenLabs')
  })

  it('escolhe a voz, volta para a padrão e ouve a amostra no idioma', async () => {
    const zh = (await import('@prosa/shared')).getLanguageAdapter('zh')
    const play = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal(
      'Audio',
      class {
        constructor(readonly src: string) {}
        play = play
        pause() {}
      }
    )

    const choice = await mountSuspended(VoiceChoice, { props: { adapter: zh, reload: 0 } })
    await flushPromises()
    const select = choice.findComponent({ name: 'USelect' })

    select.vm.$emit('update:modelValue', 'nativa-zh')
    await flushPromises()
    expect(fake.chosen.zh).toEqual({ id: 'nativa-zh', name: 'Mei' })

    const listen = choice.findAll('button').find((button) => button.text() === 'Ouvir')
    await listen!.trigger('click')
    await flushPromises()
    expect(fake.clips).toEqual([
      { text: zh.voiceSample, language: 'zh', voice: { provider: 'elevenlabs', voiceId: 'nativa-zh' } },
    ])
    expect(play).toHaveBeenCalledOnce()

    select.vm.$emit('update:modelValue', '__padrao__')
    await flushPromises()
    expect(fake.chosen.zh).toBeNull()

    // a amostra da padrão usa a voz padrão do app
    await listen!.trigger('click')
    await flushPromises()
    expect(fake.clips[1]?.voice).toEqual({ provider: 'elevenlabs', voiceId: 'sarah' })

    vi.unstubAllGlobals()
  })
})
