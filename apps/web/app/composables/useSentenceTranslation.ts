import type { MaybeRefOrGetter } from 'vue'
import { getLanguageAdapter, type LanguageCode } from '@prosa/shared'

/**
 * A leitura "com apoio" (VUL-48): embaixo de cada frase do leitor, a
 * tradução em português, em letra menor e apagada.
 *
 * - Ligar e desligar é o andaime `traducao_da_frase` (o padrão do nível:
 *   só o iniciante), que se troca no "Aa" e em Configurações.
 * - A tradução fica escondida até a pessoa tocar ("ver tradução"), para
 *   ela tentar ler primeiro; `always` (no "Aa", neste navegador) a deixa
 *   sempre à mostra.
 */
export function useSentenceTranslation(language?: MaybeRefOrGetter<LanguageCode | undefined>) {
  const preferences = usePreferencesStore()
  const code = computed(() => toValue(language) ?? preferences.language)
  const scaffolds = useScaffolds(code)
  const store = useLanguageSettingsStore()
  const { settings } = useReaderSettings()

  const available = computed(() =>
    getLanguageAdapter(code.value).scaffolds.includes('traducao_da_frase')
  )
  const on = computed(() => available.value && scaffolds.isOn('traducao_da_frase'))

  async function set(next: boolean) {
    if (!available.value || next === on.value) return
    await store.update(code.value, { scaffolds: { traducao_da_frase: next } })
  }

  const always = computed({
    get: () => settings.value.translationAlways,
    set: (value: boolean) => {
      settings.value.translationAlways = value
    },
  })

  return { available, on, set, always }
}
