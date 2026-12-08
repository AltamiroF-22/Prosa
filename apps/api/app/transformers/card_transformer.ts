import type Card from '#models/card'
import type Attempt from '#models/attempt'
import type { QueueItem } from '#services/study/queue_service'
import { BaseTransformer } from '@adonisjs/core/transformers'
import LexemeTransformer from '#transformers/lexeme_transformer'

export default class CardTransformer extends BaseTransformer<Card> {
  toObject() {
    return {
      ...this.pick(this.resource, [
        'id',
        'lexemeId',
        'senseId',
        'language',
        'step',
        'due',
        'state',
        'reps',
        'lapses',
        'lastReview',
        'helpReveals',
        'example',
        'archivedAt',
        'knownAt',
      ]),
      // Cada Item aninhado tem o próprio limite de profundidade (padrão 1,
      // contado da raiz). 3 deixa passar as leituras e os significados do
      // lexema até dentro de um item da fila (item → card → lexema → leituras).
      lexeme: LexemeTransformer.transform(this.whenLoaded(this.resource.lexeme))?.depth(3),
    }
  }
}

/**
 * Item da fila. Precisa de transformer próprio: um Item dentro de um
 * array comum (.map) não é resolvido pelo serializer e sairia cru.
 */
export class QueueItemTransformer extends BaseTransformer<QueueItem> {
  toObject() {
    return {
      reason: this.resource.reason,
      card: CardTransformer.transform(this.resource.card).depth(3),
    }
  }
}

export class AttemptTransformer extends BaseTransformer<Attempt> {
  toObject() {
    return this.pick(this.resource, [
      'id',
      'cardId',
      'answer',
      'typed',
      'helpUsed',
      'stepBefore',
      'stepAfter',
      'dueBefore',
      'dueAfter',
      'elapsedMs',
      'createdAt',
    ])
  }
}
