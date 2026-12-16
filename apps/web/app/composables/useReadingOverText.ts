import type { MaybeRefOrGetter } from 'vue'
import {
  getLanguageAdapter,
  readingName,
  type LanguageCode,
  type ReadingOverTextMode,
} from '@prosa/shared'

/**
 * A leitura (pinyin) sobre o texto do leitor (VUL-46), com as três opções
 * do "Aa":
 * - `novos`: só no que a pessoa ainda não sabe;
 * - `sempre`: em todo caractere;
 * - `nunca`: só os caracteres.
 *
 * Ligar ou desligar é o andaime `leitura_no_texto` (o padrão do nível, que
 * se troca também em Configurações): desligado é `nunca`. Ligado, o
 * `sempre` fica nos ajustes do leitor, neste navegador.
 *
 * Só vale no idioma que põe a leitura sobre cada caractere (o mandarim).
 */
export function useReadingOverText(language?: MaybeRefOrGetter<LanguageCode | undefined>) {
  const preferences = usePreferencesStore()
  const code = computed(() => toValue(language) ?? preferences.language)
  const scaffolds = useScaffolds(code)
  const store = useLanguageSettingsStore()
  const { settings } = useReaderSettings()

  const adapter = computed(() => getLanguageAdapter(code.value))
  const available = computed(
    () => adapter.value.readingByCharacter && adapter.value.scaffolds.includes('leitura_no_texto')
  )

  const mode = computed<ReadingOverTextMode>(() => {
    if (!available.value || !scaffolds.isOn('leitura_no_texto')) return 'nunca'
    return settings.value.readingAlways ? 'sempre' : 'novos'
  })

  /** Troca a opção: `nunca` desliga o andaime; as outras o ligam. */
  async function setMode(next: ReadingOverTextMode) {
    if (!available.value || next === mode.value) return
    if (next !== 'nunca') settings.value.readingAlways = next === 'sempre'
    const on = next !== 'nunca'
    if (scaffolds.isOn('leitura_no_texto') !== on) {
      await store.update(code.value, { scaffolds: { leitura_no_texto: on } })
    }
  }

  return {
    available,
    mode,
    setMode,
    /** "pinyin", para os rótulos ("Mostrar pinyin"). */
    name: computed(() => readingName(adapter.value)),
  }
}
