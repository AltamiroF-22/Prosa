import type { MaybeRefOrGetter } from 'vue'
import { getLanguageAdapter, type LanguageCode } from '@prosa/shared'

/**
 * As palavras em cores alternadas no leitor (VUL-58): no idioma sem espaço
 * entre as palavras (o mandarim), a cor do texto alterna de palavra em
 * palavra, para o iniciante ver onde cada uma começa e termina.
 *
 * É o andaime `palavras_em_cores`: o padrão do nível (só o iniciante), que
 * se troca no "Aa" do leitor e em Configurações. Quais idiomas o têm diz o
 * `adapter.scaffolds`.
 */
export function useWordColors(language?: MaybeRefOrGetter<LanguageCode | undefined>) {
  const preferences = usePreferencesStore()
  const code = computed(() => toValue(language) ?? preferences.language)
  const scaffolds = useScaffolds(code)
  const store = useLanguageSettingsStore()

  const available = computed(() =>
    getLanguageAdapter(code.value).scaffolds.includes('palavras_em_cores')
  )
  const on = computed(() => available.value && scaffolds.isOn('palavras_em_cores'))

  async function set(next: boolean) {
    if (!available.value || next === on.value) return
    await store.update(code.value, { scaffolds: { palavras_em_cores: next } })
  }

  return { available, on, set }
}
