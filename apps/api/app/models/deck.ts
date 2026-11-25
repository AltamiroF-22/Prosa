import { DeckSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { LanguageCode } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

export default class Deck extends compose(DeckSchema, ownedByUser) {
  declare language: LanguageCode
}
