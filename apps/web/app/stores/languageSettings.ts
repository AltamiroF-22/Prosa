import { defineStore } from 'pinia'
import type { LanguageCode, LanguageSettingsView } from '@prosa/shared'
import type { LanguageSettingsChange } from '~/composables/useLanguageSettingsApi'

/**
 * O nível e os andaimes de cada idioma do usuário logado, como a API deu.
 * Carrega cada idioma uma vez e esquece tudo quando o usuário muda. Quem lê
 * os andaimes usa o `useScaffolds`, não este store direto.
 */
export const useLanguageSettingsStore = defineStore('languageSettings', () => {
  const session = useSessionStore()
  const byLanguage = ref<Partial<Record<LanguageCode, LanguageSettingsView>>>({})
  const pending = new Map<LanguageCode, Promise<LanguageSettingsView | null>>()

  // outra conta no mesmo navegador: nada do anterior fica
  watch(
    () => session.user?.id,
    () => {
      byLanguage.value = {}
      pending.clear()
    }
  )

  /** Carrega o idioma se ainda não veio (pedidos iguais esperam o mesmo). */
  function load(language: LanguageCode): Promise<LanguageSettingsView | null> {
    const loaded = byLanguage.value[language]
    if (loaded) return Promise.resolve(loaded)
    const waiting = pending.get(language)
    if (waiting) return waiting

    const request = useLanguageSettingsApi()
      .show(language)
      .then((view) => {
        byLanguage.value = { ...byLanguage.value, [language]: view }
        return view
      })
      .catch(() => null)
      .finally(() => pending.delete(language))
    pending.set(language, request)
    return request
  }

  async function update(language: LanguageCode, change: LanguageSettingsChange) {
    const view = await useLanguageSettingsApi().update(language, change)
    byLanguage.value = { ...byLanguage.value, [language]: view }
    return view
  }

  return { byLanguage, load, update }
})
