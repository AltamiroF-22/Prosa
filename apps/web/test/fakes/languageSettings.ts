import {
  activeScaffolds,
  applyScaffoldChanges,
  defaultNewPerDay,
  getLanguageAdapter,
  normalizeScaffoldChoices,
  type LanguageCode,
  type LanguageLevel,
  type LanguageSettingsView,
  type ScaffoldChoices,
} from '@prosa/shared'
import type { LanguageSettingsChange } from '~/composables/useLanguageSettingsApi'

/**
 * Uma API do nível por idioma em memória, com as mesmas regras da de
 * verdade (as do shared). Para trocar o `useLanguageSettingsApi` com
 * `mockNuxtImport`.
 */
export function fakeLanguageSettings() {
  const rows: Partial<
    Record<LanguageCode, { level: LanguageLevel | null; newPerDay: number | null; choices: ScaffoldChoices }>
  > = {}
  const calls: [LanguageCode, LanguageSettingsChange][] = []

  function view(language: LanguageCode): LanguageSettingsView {
    const adapter = getLanguageAdapter(language)
    const row = rows[language] ?? { level: null, newPerDay: null, choices: {} }
    const active = activeScaffolds(adapter, row.level, row.choices)
    const fallback = defaultNewPerDay(adapter, row.level)
    return {
      language,
      level: row.level,
      newPerDay: row.newPerDay ?? fallback,
      defaultNewPerDay: fallback,
      newPerDayChosen: row.newPerDay !== null,
      scaffolds: Object.fromEntries(adapter.scaffolds.map((s) => [s, active[s]])),
      scaffoldChoices: row.choices,
    }
  }

  return {
    rows,
    calls,
    api: {
      async show(language: LanguageCode) {
        return view(language)
      },
      async update(language: LanguageCode, change: LanguageSettingsChange) {
        calls.push([language, change])
        const row = (rows[language] ??= { level: null, newPerDay: null, choices: {} })
        let choices = row.choices
        if (change.level !== undefined && change.level !== row.level) {
          row.level = change.level
          choices = {}
        }
        if (change.newPerDay !== undefined) row.newPerDay = change.newPerDay
        choices = applyScaffoldChanges(choices, change.scaffolds ?? {})
        row.choices = normalizeScaffoldChoices(getLanguageAdapter(language), row.level, choices)
        return view(language)
      },
    },
  }
}
