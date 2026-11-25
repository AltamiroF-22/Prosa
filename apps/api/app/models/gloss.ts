import { GlossSchema } from '#database/schema'
import type { GlossLang, LanguageCode } from '@prosa/shared'

export default class Gloss extends GlossSchema {
  declare language: LanguageCode
  declare lang: GlossLang
}
