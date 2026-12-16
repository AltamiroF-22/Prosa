import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import type { Scaffold } from '@prosa/shared'
import LanguageSettingsService from '#services/study/language_settings_service'
import {
  languageSettingsQueryValidator,
  languageSettingsValidator,
} from '#validators/language_settings'

/** O nível de cada idioma e os andaimes do modo iniciante (VUL-44). */
@inject()
export default class LanguageSettingsController {
  constructor(private settings: LanguageSettingsService) {}

  /** GET /language-settings?language= */
  async show({ auth, request }: HttpContext) {
    const { language } = await request.validateUsing(languageSettingsQueryValidator)
    return { data: await this.settings.show(auth.getUserOrFail(), language) }
  }

  /** PATCH /language-settings/:language: o nível, o limite de novas e os andaimes. */
  async update({ auth, request }: HttpContext) {
    const { params, level, newPerDay, scaffolds } =
      await request.validateUsing(languageSettingsValidator)
    return {
      data: await this.settings.update(auth.getUserOrFail(), params.language, {
        level,
        newPerDay,
        scaffolds: scaffolds as Partial<Record<Scaffold, boolean | null>> | undefined,
      }),
    }
  }
}
