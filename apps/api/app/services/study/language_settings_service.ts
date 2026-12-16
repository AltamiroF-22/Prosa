import {
  activeScaffolds,
  applyScaffoldChanges,
  defaultNewPerDay,
  getLanguageAdapter,
  normalizeScaffoldChoices,
  type LanguageCode,
  type LanguageLevel,
  type LanguageSettingsView,
  type Scaffold,
  type ScaffoldChoices,
} from '@prosa/shared'
import UserLanguageSetting from '#models/user_language_setting'
import type { Owner } from '#models/mixins/owned_by_user'

/** O que se pode mudar de uma vez (`PATCH /language-settings/:language`). */
export interface LanguageSettingsChange {
  level?: LanguageLevel
  /** Nulo: volta ao padrão do nível. */
  newPerDay?: number | null
  /** Por andaime: ligado, desligado ou nulo (volta ao padrão do nível). */
  scaffolds?: Partial<Record<Scaffold, boolean | null>>
}

/**
 * O nível de cada idioma do usuário, o limite de novas e os andaimes do
 * modo iniciante (VUL-44). O nível só escolhe os padrões: o limite e cada
 * andaime podem ser trocados à mão. A regra de "está ligado?" é do shared
 * (`activeScaffolds`).
 */
export default class LanguageSettingsService {
  async find(user: Owner, language: LanguageCode) {
    return UserLanguageSetting.ownedBy(user).where('language', language).first()
  }

  async show(user: Owner, language: LanguageCode): Promise<LanguageSettingsView> {
    return this.view(language, await this.find(user, language))
  }

  /** Se o andaime está ligado agora no idioma (`activeScaffolds`, do shared). */
  async isOn(user: Owner, language: LanguageCode, scaffold: Scaffold): Promise<boolean> {
    const setting = await this.find(user, language)
    return activeScaffolds(
      getLanguageAdapter(language),
      setting?.level ?? null,
      setting?.scaffolds ?? {}
    )[scaffold]
  }

  /** O limite de frases novas por dia que vale agora (a fila usa). */
  async newPerDay(user: Owner, language: LanguageCode): Promise<number> {
    const setting = await this.find(user, language)
    return (
      setting?.newPerDay ?? defaultNewPerDay(getLanguageAdapter(language), setting?.level ?? null)
    )
  }

  /**
   * Muda o que veio. Trocar o nível volta os andaimes ao padrão do novo nível
   * (a escolha à mão era em relação ao nível antigo); o limite escolhido fica.
   */
  async update(
    user: Owner,
    language: LanguageCode,
    change: LanguageSettingsChange
  ): Promise<LanguageSettingsView> {
    const adapter = getLanguageAdapter(language)
    const setting =
      (await this.find(user, language)) ??
      new UserLanguageSetting().merge({
        userId: user.id,
        language,
        level: null,
        newPerDay: null,
        scaffolds: {},
      })

    let choices: ScaffoldChoices = setting.scaffolds ?? {}
    if (change.level !== undefined && change.level !== setting.level) {
      setting.level = change.level
      choices = {}
    }
    if (change.newPerDay !== undefined) setting.newPerDay = change.newPerDay

    if (change.scaffolds) choices = applyScaffoldChanges(choices, change.scaffolds)
    setting.scaffolds = normalizeScaffoldChoices(adapter, setting.level, choices)

    await setting.save()
    return this.view(language, setting)
  }

  private view(language: LanguageCode, setting: UserLanguageSetting | null): LanguageSettingsView {
    const adapter = getLanguageAdapter(language)
    const level = setting?.level ?? null
    const choices = setting?.scaffolds ?? {}
    const active = activeScaffolds(adapter, level, choices)
    const fallback = defaultNewPerDay(adapter, level)

    return {
      language,
      level,
      newPerDay: setting?.newPerDay ?? fallback,
      defaultNewPerDay: fallback,
      newPerDayChosen: setting?.newPerDay !== null && setting?.newPerDay !== undefined,
      scaffolds: Object.fromEntries(
        adapter.scaffolds.map((scaffold) => [scaffold, active[scaffold]])
      ),
      scaffoldChoices: normalizeScaffoldChoices(adapter, level, choices),
    }
  }
}
