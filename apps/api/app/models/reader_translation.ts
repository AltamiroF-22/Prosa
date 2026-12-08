import { ReaderTranslationSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode, TranslationScope } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** Uma palavra ou frase que a IA traduziu para o usuário, guardada. Ver ReaderTranslationService. */
export default class ReaderTranslation extends compose(ReaderTranslationSchema, ownedByUser) {
  declare language: LanguageCode
  declare scope: TranslationScope
}
