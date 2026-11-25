import { NotImplementedError, type LanguageAdapter, type Token } from './adapter.js'

export const zhAdapter: LanguageAdapter = {
  code: 'zh',
  label: '中文',
  readingSystem: 'pinyin',
  defaultNewPerDay: 8,

  tokenize(_text: string): Token[] {
    throw new NotImplementedError('zh', 'tokenize')
  },
  reading(_word: string): string | null {
    throw new NotImplementedError('zh', 'reading')
  },
  matchesAnswer(_expected: string, _typed: string): boolean {
    throw new NotImplementedError('zh', 'matchesAnswer')
  },
  level(_word: string): string | null {
    throw new NotImplementedError('zh', 'level')
  },
}
