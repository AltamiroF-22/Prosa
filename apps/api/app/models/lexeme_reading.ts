import { LexemeReadingSchema } from '#database/schema'
import type { LanguageCode } from '@prosa/shared'

export default class LexemeReading extends LexemeReadingSchema {
  declare language: LanguageCode
}
