import { NotImplementedError, type LanguageAdapter, type Token } from './adapter.js'

export const enAdapter: LanguageAdapter = {
  code: 'en',
  label: 'English',
  readingSystem: 'ipa',
  defaultNewPerDay: 20,

  tokenize(_text: string): Token[] {
    throw new NotImplementedError('en', 'tokenize')
  },
  reading(_word: string): string | null {
    throw new NotImplementedError('en', 'reading')
  },
  matchesAnswer(_expected: string, _typed: string): boolean {
    throw new NotImplementedError('en', 'matchesAnswer')
  },
  level(_word: string): string | null {
    throw new NotImplementedError('en', 'level')
  },
}
