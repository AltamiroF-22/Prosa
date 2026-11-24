import { defineStore } from 'pinia'
import {
  LANGUAGE_CODES,
  getLanguageAdapter,
  isLanguageCode,
  listLanguageAdapters,
  type LanguageCode,
} from '@prosa/shared'

const LANGUAGE_KEY = 'prosa.idioma'

export type Theme = 'light' | 'dark'

/**
 * Idioma ativo e tema. Por enquanto ficam só neste navegador; quando as
 * configurações do usuário existirem na API, o idioma passa a vir de lá.
 */
export const usePreferencesStore = defineStore('preferences', () => {
  const stored = readStored(LANGUAGE_KEY)
  const language = ref<LanguageCode>(isLanguageCode(stored) ? stored : LANGUAGE_CODES[0])

  /** Opções do seletor de idioma, vindas dos adapters. */
  const languages = listLanguageAdapters().map((adapter) => ({
    value: adapter.code,
    label: adapter.label,
  }))

  const languageLabel = computed(() => getLanguageAdapter(language.value).label)

  function setLanguage(code: LanguageCode) {
    language.value = code
    writeStored(LANGUAGE_KEY, code)
  }

  // O tema é aplicado pelo color mode do Nuxt UI (classe .dark no <html>),
  // que também guarda a escolha.
  const colorMode = useColorMode()

  const theme = computed<Theme>(() => (colorMode.value === 'dark' ? 'dark' : 'light'))

  function setTheme(value: Theme) {
    colorMode.preference = value
  }

  return { language, languages, languageLabel, setLanguage, theme, setTheme }
})
