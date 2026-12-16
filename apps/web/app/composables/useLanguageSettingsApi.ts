import type { LanguageCode, LanguageLevel, LanguageSettingsView, Scaffold } from '@prosa/shared'

/** O que muda de uma vez: `newPerDay` nulo e um andaime nulo voltam ao padrão do nível. */
export interface LanguageSettingsChange {
  level?: LanguageLevel
  newPerDay?: number | null
  scaffolds?: Partial<Record<Scaffold, boolean | null>>
}

/**
 * Chamadas do nível de cada idioma e dos andaimes (VUL-44). Quem lê os
 * andaimes é o `useScaffolds`. Os testes trocam este composable por um falso.
 */
export function useLanguageSettingsApi() {
  const api = useApi()

  return {
    async show(language: LanguageCode) {
      const response = await api<{ data: LanguageSettingsView }>('/language-settings', {
        query: { language },
      })
      return response.data
    },

    async update(language: LanguageCode, change: LanguageSettingsChange) {
      const response = await api<{ data: LanguageSettingsView }>(
        `/language-settings/${language}`,
        { method: 'PATCH', body: change }
      )
      return response.data
    },
  }
}
