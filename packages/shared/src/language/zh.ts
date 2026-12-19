import { SCAFFOLDS } from '../level.js'
import {
  NotImplementedError,
  looseAnswer,
  tokensFromPieces,
  type LanguageAdapter,
  type WordSegmenter,
} from './adapter.js'
import { splitPinyin } from './pinyin.js'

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

/** Os tons do mandarim, para a dica da nota de pronúncia. */
const TONES: Record<number, { name: string; tip: string }> = {
  1: { name: '1º tom', tip: 'o 1º tom é alto e reto, como uma nota cantada e sustentada.' },
  2: { name: '2º tom', tip: 'o 2º tom sobe, como numa pergunta: “é?”.' },
  3: { name: '3º tom', tip: 'o 3º tom desce e volta a subir; no meio da frase, fica só baixo.' },
  4: { name: '4º tom', tip: 'o 4º tom cai rápido e firme, como uma ordem: “já!”.' },
  5: { name: 'tom neutro', tip: 'o tom neutro é curto e leve, sem força.' },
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
  beginnerNewPerDay: 5,
  scaffolds: SCAFFOLDS,
  mergesWithDictionary: true,
  // por enquanto o mandarim só traduz e cria (o resto fica na VUL-27)
  sentenceChanges: [],
  changeGuides: {},
  // cada som é uma sílaba inteira, com o tom: a última conta como as outras
  skipLastSound: false,
  // o pinyin vai sobre cada caractere (VUL-46)
  readingByCharacter: true,
  // como o dicionário guarda (HSK 3.0; o 7–9 é um nível só)
  wordLevels: ['HSK1', 'HSK2', 'HSK3', 'HSK4', 'HSK5', 'HSK6', 'HSK7-9'],
  assumedKnownLevel: { iniciante: 'HSK1', intermediario: 'HSK3', avancado: 'HSK5' },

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
  splitReading(term, reading) {
    return splitPinyin(term, reading)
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
  soundGuide(sound) {
    // o provedor dá a sílaba com o número do tom: "ming 2"
    const match = /^(\S+)\s*([1-5])$/.exec(sound.trim())
    if (!match) return null
    const tone = TONES[Number(match[2])]!
    return { label: `${match[1]} (${tone.name})`, tip: `Ouça a certa e confira o tom: ${tone.tip}` }
  },
  levelLabel(level) {
    return level.replace(/^HSK/, 'HSK ').replace('-', '–')
  },
  baseForms() {
    // o mandarim não flexiona
    return []
  },
}
