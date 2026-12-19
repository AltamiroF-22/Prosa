import { describe, expect, it } from 'vitest'
import {
  difficultyBand,
  getLanguageAdapter,
  isAssumedKnown,
  textDifficulty,
  type DifficultyWord,
} from '../src/index.js'

const en = getLanguageAdapter('en')
const zh = getLanguageAdapter('zh')

const words = (count: number, word: DifficultyWord) => Array.from({ length: count }, () => word)

describe('dificuldade do texto', () => {
  it('conta as palavras novas, com repetição, e a faixa', () => {
    const difficulty = textDifficulty(en, [
      ...words(90, { level: 'A1', known: true }),
      ...words(10, { level: 'B2', known: false }),
    ])

    expect(difficulty.wordCount).toBe(100)
    expect(difficulty.newWords).toBe(10)
    expect(difficulty.newPercent).toBe(10)
    expect(difficulty.band).toBe('no_ponto')
  })

  it('separa fácil, no ponto e difícil', () => {
    expect(difficultyBand(0, 100)).toBe('facil')
    expect(difficultyBand(2, 100)).toBe('facil')
    expect(difficultyBand(3, 100)).toBe('no_ponto')
    expect(difficultyBand(10, 100)).toBe('no_ponto')
    expect(difficultyBand(11, 100)).toBe('dificil')
    expect(difficultyBand(0, 0)).toBe('facil')
  })

  it('o nível do texto é o que cobre 90% das palavras com nível', () => {
    const difficulty = textDifficulty(zh, [
      ...words(50, { level: 'HSK1', known: true }),
      ...words(40, { level: 'HSK2', known: false }),
      ...words(10, { level: 'HSK7-9', known: false }),
      // fora do dicionário (nomes) não entram na conta do nível
      ...words(30, { level: null, known: false }),
    ])

    expect(difficulty.level).toBe('HSK2')
    expect(difficulty.levels).toEqual([
      { level: 'HSK1', words: 50 },
      { level: 'HSK2', words: 40 },
      { level: 'HSK3', words: 0 },
      { level: 'HSK4', words: 0 },
      { level: 'HSK5', words: 0 },
      { level: 'HSK6', words: 0 },
      { level: 'HSK7-9', words: 10 },
    ])
  })

  it('sem palavra com nível, o texto fica sem nível', () => {
    expect(textDifficulty(en, words(3, { level: null, known: false })).level).toBeNull()
    expect(textDifficulty(en, []).newPercent).toBe(0)
  })

  it('supõe conhecidas as palavras comuns do nível da pessoa', () => {
    // o iniciante conhece o HSK 1 (senão todo texto seria 100% novo)
    expect(isAssumedKnown(zh, 'iniciante', 'HSK1')).toBe(true)
    expect(isAssumedKnown(zh, 'iniciante', 'HSK2')).toBe(false)
    expect(isAssumedKnown(zh, 'intermediario', 'HSK3')).toBe(true)
    // quem não respondeu vale como intermediário
    expect(isAssumedKnown(en, null, 'B1')).toBe(true)
    expect(isAssumedKnown(en, null, 'B2')).toBe(false)
    expect(isAssumedKnown(en, 'avancado', 'C1')).toBe(true)
    expect(isAssumedKnown(en, 'avancado', null)).toBe(false)
    expect(isAssumedKnown(en, 'avancado', 'HSK1')).toBe(false)
  })
})

describe('formas de base (para achar o nível)', () => {
  it.each([
    ['cats', 'cat'],
    ['likes', 'like'],
    ['liked', 'like'],
    ['stopped', 'stop'],
    ['running', 'run'],
    ['making', 'make'],
    ['studies', 'study'],
    ['watches', 'watch'],
    ['went', 'go'],
    ['children', 'child'],
    ['bigger', 'big'],
    ['happier', 'happy'],
    ['quickly', 'quick'],
    ["mother's", 'mother'],
  ])('"%s" tenta "%s"', (word, base) => {
    expect(en.baseForms(word)).toContain(base)
  })

  it('não devolve a própria palavra, e o mandarim não flexiona', () => {
    expect(en.baseForms('read')).not.toContain('read')
    expect(en.baseForms('cat')).toEqual([])
    expect(zh.baseForms('喜欢')).toEqual([])
  })
})
