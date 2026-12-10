import { AttemptSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode, ReviewAnswer } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** Uma resposta a um card da frase, com o antes e o depois da data. */
export default class Attempt extends compose(AttemptSchema, ownedByUser) {
  declare language: LanguageCode
  declare answer: ReviewAnswer
  /** A resposta que a correção sugeriu; null quando não houve sugestão. */
  declare suggestedAnswer: ReviewAnswer | null
}
