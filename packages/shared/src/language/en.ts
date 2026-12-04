import { NotImplementedError, tokensFromPieces, type LanguageAdapter } from './adapter.js'

/**
 * Palavra em inglês: letras, com contrações (don't, I'm, it’s) e hífen
 * (well-known) dentro dela. Apóstrofo na ponta (students', 'em) fica de fora.
 */
const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*(?:-[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*)*/gu

export const enAdapter: LanguageAdapter = {
  code: 'en',
  label: 'English',
  locale: 'en-US',
  speechRate: 0.95,
  voiceLocales: ['en-US', 'en-GB', 'en'],
  voiceSample: "Hi! Let's read something together today.",
  readingSystem: 'ipa',
  defaultNewPerDay: 20,
  mergesWithDictionary: false,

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
  reading() {
    throw new NotImplementedError('en', 'reading')
  },
  matchesAnswer() {
    throw new NotImplementedError('en', 'matchesAnswer')
  },
  level() {
    throw new NotImplementedError('en', 'level')
  },
}
