import {
  NotImplementedError,
  looseAnswer,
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
  ptName: 'chinês',
  locale: 'zh-CN',
  speechRate: 0.8,
  // mandarim; zh-HK (cantonês) fica de fora
  voiceLocales: ['zh-CN', 'zh-SG', 'zh-TW', 'cmn'],
  voiceSample: '你好！今天我们一起读一点中文吧。',
  readingSystem: 'pinyin',
  defaultNewPerDay: 8,
  mergesWithDictionary: true,
  // por enquanto o mandarim só traduz e cria (o resto fica na VUL-27)
  sentenceChanges: [],
  changeGuides: {},

  tokenize(text) {
    if (!segmenter) {
      throw new Error('Segmentador do mandarim não configurado (setChineseSegmenter)')
    }
    // Só é palavra estudável o pedaço com caractere chinês; pontuação,
    // número e letras latinas ficam como texto comum
    return tokensFromPieces(text, segmenter(text), (piece) => HAN.test(piece))
  },
  wordAudioPath(term) {
    // gravações do audio-cmn (Yue Tan, CC BY-SA), em apps/web/public/audio/zh
    const word = term.trim()
    return word ? `zh/cmn-${word}.mp3` : null
  },
  normalize(term) {
    return term.replace(/\s+/g, '')
  },
  reading() {
    throw new NotImplementedError('zh', 'reading')
  },
  matchesAnswer(expected, typed) {
    // só os caracteres contam: pontuação chinesa ou ocidental e espaços ficam de fora
    const want = looseAnswer(expected)
    return want.length > 0 && want === looseAnswer(typed)
  },
  realLifeUrl(term) {
    const word = term.trim()
    return word ? `https://youglish.com/pronounce/${encodeURIComponent(word)}/chinese` : null
  },
  level() {
    throw new NotImplementedError('zh', 'level')
  },
}
