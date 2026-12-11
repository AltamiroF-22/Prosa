import type Card from '#models/card'
import type Attempt from '#models/attempt'
import type ReviewCard from '#models/review_card'
import { BaseTransformer } from '@adonisjs/core/transformers'
import LexemeTransformer from '#transformers/lexeme_transformer'

/** O card do sentido (o da palavra no leitor). */
export default class CardTransformer extends BaseTransformer<Card> {
  toObject() {
    return {
      ...this.pick(this.resource, [
        'id',
        'lexemeId',
        'senseId',
        'language',
        'helpReveals',
        'example',
        'archivedAt',
        'knownAt',
      ]),
      // Cada Item aninhado tem o próprio limite de profundidade (padrão 1,
      // contado da raiz). 3 deixa passar as leituras e os significados do
      // lexema (card → lexema → leituras).
      lexeme: LexemeTransformer.transform(this.whenLoaded(this.resource.lexeme))?.depth(3),
    }
  }
}

/** Um card da frase, depois da resposta. */
export class ReviewCardTransformer extends BaseTransformer<ReviewCard> {
  toObject() {
    return this.pick(this.resource, [
      'id',
      'noteId',
      'kind',
      'change',
      'due',
      'state',
      'reps',
      'lapses',
      'lastReview',
      'helpReveals',
    ])
  }
}

export class AttemptTransformer extends BaseTransformer<Attempt> {
  toObject() {
    return this.pick(this.resource, [
      'id',
      'reviewCardId',
      'answer',
      'suggestedAnswer',
      'typed',
      'spoken',
      'helpUsed',
      'hintsUsed',
      'stateBefore',
      'dueBefore',
      'dueAfter',
      'elapsedMs',
      'createdAt',
    ])
  }
}
