import { SENTENCE_CHANGES } from '../study.js'
import {
  NotImplementedError,
  looseAnswer,
  tokensFromPieces,
  type LanguageAdapter,
} from './adapter.js'
import { englishBaseForms } from './en_base_forms.js'
import { EN_CHANGE_GUIDES } from './en_change_guides.js'
import { EN_SOUND_GUIDES } from './en_sound_guides.js'

/**
 * Palavra em inglês: letras, com contrações (don't, I'm, it’s) e hífen
 * (well-known) dentro dela. Apóstrofo na ponta (students', 'em) fica de fora.
 */
const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*(?:-[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*)*/gu

export const enAdapter: LanguageAdapter = {
  code: 'en',
  label: 'English',
  ptName: 'inglês',
  locale: 'en-US',
  speechRate: 0.95,
  voiceLocales: ['en-US', 'en-GB', 'en'],
  voiceSample: "Hi! Let's read something together today.",
  readingSystem: 'ipa',
  defaultNewPerDay: 20,
  beginnerNewPerDay: 10,
  // o IPA não vai sobre o texto nem serve de resposta; as palavras já vêm
  // separadas por espaço (sem as palavras em cores)
  scaffolds: [
    'significado_ao_tocar',
    'traducao_da_frase',
    'primeiro_contato',
    'frase_curta',
    'pecas',
  ],
  mergesWithDictionary: false,
  sentenceChanges: SENTENCE_CHANGES,
  changeGuides: EN_CHANGE_GUIDES,
  skipLastSound: true,
  readingByCharacter: false,
  // CEFR, como o dicionário guarda (CEFR-J com a lista Octanove)
  wordLevels: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
  assumedKnownLevel: { iniciante: 'A1', intermediario: 'B1', avancado: 'C1' },

  tokenize(text) {
    const words = text.match(WORD) ?? []
    return tokensFromPieces(text, words, () => true)
  },
  wordAudioPath() {
    return null
  },
  normalize(term) {
    return term.trim().replace(/’/g, "'").replace(/\s+/g, ' ').toLowerCase()
  },
  splitReading() {
    return null
  },
  reading() {
    throw new NotImplementedError('en', 'reading')
  },
  matchesAnswer(expected, typed) {
    const want = looseAnswer(expected)
    return want.length > 0 && want === looseAnswer(typed)
  },
  realLifeUrl(term) {
    const word = term.trim()
    return word ? `https://youglish.com/pronounce/${encodeURIComponent(word)}/english` : null
  },
  soundGuide(sound) {
    return EN_SOUND_GUIDES[sound] ?? null
  },
  levelLabel(level) {
    return level
  },
  baseForms(word) {
    return englishBaseForms(word)
  },
}
