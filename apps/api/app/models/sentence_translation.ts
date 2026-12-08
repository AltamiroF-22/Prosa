import { SentenceTranslationSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** Uma frase que a IA traduziu para o usuário, guardada. Ver SentenceTranslationService. */
export default class SentenceTranslation extends compose(SentenceTranslationSchema, ownedByUser) {
  declare language: LanguageCode
}
