import { describe, expect, it } from 'vitest'
import {
  LANGUAGE_CODES,
  NotImplementedError,
  getLanguageAdapter,
  isLanguageCode,
  listLanguageAdapters,
  type LanguageAdapter,
} from '../src/index.js'

describe('LanguageAdapter', () => {
  it('tem uma implementação para cada idioma conhecido', () => {
    expect(LANGUAGE_CODES).toEqual(['en', 'zh'])
    for (const code of LANGUAGE_CODES) {
      expect(getLanguageAdapter(code).code).toBe(code)
    }
  })

  it('lista os adapters na ordem do seletor de idioma', () => {
    expect(listLanguageAdapters().map((adapter) => adapter.label)).toEqual(['English', '中文'])
  })

  it('declara o sistema de leitura de cada idioma', () => {
    expect(getLanguageAdapter('en').readingSystem).toBe('ipa')
    expect(getLanguageAdapter('zh').readingSystem).toBe('pinyin')
  })

  it('traz o limite padrão de palavras novas por dia de cada idioma', () => {
    expect(getLanguageAdapter('en').defaultNewPerDay).toBe(20)
    expect(getLanguageAdapter('zh').defaultNewPerDay).toBe(8)
  })

  it('reconhece só os códigos de idioma conhecidos', () => {
    expect(isLanguageCode('en')).toBe(true)
    expect(isLanguageCode('zh')).toBe(true)
    expect(isLanguageCode('pt')).toBe(false)
    expect(isLanguageCode(undefined)).toBe(false)
  })

  // Etapa 0: as implementações existem mas estão vazias. Cada método avisa
  // que falta implementar em vez de devolver um resultado inventado.
  it.each(LANGUAGE_CODES)('"%s" ainda não implementa os métodos', (code) => {
    const adapter: LanguageAdapter = getLanguageAdapter(code)

    expect(() => adapter.tokenize('texto')).toThrow(NotImplementedError)
    expect(() => adapter.reading('palavra')).toThrow(NotImplementedError)
    expect(() => adapter.matchesAnswer('a', 'a')).toThrow(NotImplementedError)
    expect(() => adapter.level('palavra')).toThrow(NotImplementedError)
  })
})
