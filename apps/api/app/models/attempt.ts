import { AttemptSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode, ReviewAnswer, Step } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

export default class Attempt extends compose(AttemptSchema, ownedByUser) {
  declare language: LanguageCode
  declare answer: ReviewAnswer
  declare stepBefore: Step
  declare stepAfter: Step
}
