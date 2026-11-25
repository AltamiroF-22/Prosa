import {
  NotImplementedError,
  tokensFromPieces,
  type LanguageAdapter,
  type WordSegmenter,
} from './adapter.js'

const HAN = /\p{Script=Han}/u

/**
 * O mandarim não separa palavras com espaço: quem corta é um segmentador
 * de verdade (jieba), que só existe no servidor. A API registra o dela ao
 * subir; no navegador o mandarim nunca é tokenizado.
 */
let segmenter: WordSegmenter | null = null

export function setChineseSegmenter(value: WordSegmenter | null) {
  segmenter = value
}

export const zhAdapter: LanguageAdapter = {
  code: 'zh',
  label: '中文',
  locale: 'zh-CN',
  speechRate: 0.8,
  readingSystem: 'pinyin',
  defaultNewPerDay: 8,
  mergesWithDictionary: true,

  tokenize(text) {
    if (!segmenter) {
      throw new Error('Segmentador do mandarim não configurado (setChineseSegmenter)')
    }
    // Só é palavra estudável o pedaço com caractere chinês; pontuação,
    // número e letras latinas ficam como texto comum
    return tokensFromPieces(text, segmenter(text), (piece) => HAN.test(piece))
  },
  normalize(term) {
    return term.replace(/\s+/g, '')
  },
  reading() {
    throw new NotImplementedError('zh', 'reading')
  },
  matchesAnswer() {
    throw new NotImplementedError('zh', 'matchesAnswer')
  },
  level() {
    throw new NotImplementedError('zh', 'level')
  },
}
