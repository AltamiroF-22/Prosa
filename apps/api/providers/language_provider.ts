import { createRequire } from 'node:module'
import type { ApplicationService } from '@adonisjs/core/types'
import { setChineseSegmenter } from '@prosa/shared'

const require = createRequire(import.meta.url)

/**
 * Liga o segmentador do mandarim (jieba, via @node-rs/jieba) ao
 * LanguageAdapter "zh". A segmentação só acontece no servidor.
 */
export default class LanguageProvider {
  constructor(protected app: ApplicationService) {}

  async boot() {
    const { Jieba } = require('@node-rs/jieba') as typeof import('@node-rs/jieba')
    const { dict } = require('@node-rs/jieba/dict.js') as typeof import('@node-rs/jieba/dict.js')
    const jieba = Jieba.withDict(dict)

    // hmm desligado: não inventa palavras fora do dicionário do jieba; o
    // dicionário do Prosa ainda junta o que for preciso depois (TextAnalyzer)
    setChineseSegmenter((text) => jieba.cut(text, false))
  }
}
