import type { MaybeRefOrGetter } from 'vue'
import type { LanguageCode, LanguageLevel, Scaffold } from '@prosa/shared'

/**
 * O único lugar onde o front pergunta se um andaime do modo iniciante está
 * ligado (VUL-44). O nível escolhe o padrão e a pessoa troca à mão em
 * Configurações; a conta é do shared (`activeScaffolds`) e vem pronta da API.
 *
 * Sem idioma, vale o idioma ativo. Enquanto a configuração não chegou (ou
 * se a API falhou), todo andaime fica desligado: é o app como era antes.
 *
 *   const scaffolds = useScaffolds()
 *   if (scaffolds.isOn('leitura_no_texto')) …
 */
export function useScaffolds(language?: MaybeRefOrGetter<LanguageCode>) {
  const preferences = usePreferencesStore()
  const store = useLanguageSettingsStore()

  const code = computed(() => toValue(language) ?? preferences.language)

  watch(code, (value) => void store.load(value), { immediate: true })

  const settings = computed(() => store.byLanguage[code.value] ?? null)

  return {
    settings,
    ready: computed(() => settings.value !== null),
    level: computed<LanguageLevel | null>(() => settings.value?.level ?? null),
    /** Se a pessoa ainda não respondeu "Quanto você já sabe?" neste idioma. */
    needsLevel: computed(() => settings.value !== null && settings.value.level === null),
    isOn: (scaffold: Scaffold) => settings.value?.scaffolds[scaffold] === true,
  }
}
