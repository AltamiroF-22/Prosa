import { ReadingDoubtSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/**
 * O sinal de dúvida do pinyin sobre o texto (VUL-46): a pessoa pediu a
 * leitura de um caractere que o app escondia, e ela volta a aparecer até
 * `until` (ou até a próxima revisão boa de uma palavra com ele). Ver
 * ReadingDoubtService.
 */
export default class ReadingDoubt extends compose(ReadingDoubtSchema, ownedByUser) {
  declare language: LanguageCode
}
