import type Lexeme from '#models/lexeme'
import type LexemeReading from '#models/lexeme_reading'
import type Gloss from '#models/gloss'
import { BaseTransformer } from '@adonisjs/core/transformers'

export class ReadingTransformer extends BaseTransformer<LexemeReading> {
  toObject() {
    return this.pick(this.resource, ['reading', 'isPrimary'])
  }
}

export class GlossTransformer extends BaseTransformer<Gloss> {
  toObject() {
    return this.pick(this.resource, ['lang', 'definition', 'source'])
  }
}

export default class LexemeTransformer extends BaseTransformer<Lexeme> {
  toObject() {
    return {
      ...this.pick(this.resource, [
        'id',
        'language',
        'term',
        'sense',
        'kind',
        'level',
        'frequencyRank',
      ]),
      readings: ReadingTransformer.transform(this.whenLoaded(this.resource.readings)),
      glosses: GlossTransformer.transform(this.whenLoaded(this.resource.glosses)),
    }
  }
}
