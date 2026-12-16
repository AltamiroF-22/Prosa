import { describe, expect, it } from 'vitest'
import {
  characterKey,
  characterReadings,
  getLanguageAdapter,
  knownCharacters,
  readingOverText,
  readingVisible,
  splitPinyin,
  type CharReading,
} from '../src/index.js'

const en = getLanguageAdapter('en')
const zh = getLanguageAdapter('zh')

describe('pinyin por caractere (VUL-46)', () => {
  it('divide a leitura com espaço, uma sílaba por caractere', () => {
    expect(splitPinyin('喜欢', 'xǐ huan')).toEqual(['xǐ', 'huan'])
    expect(splitPinyin('阿拉伯语', 'Ā lā bó yǔ')).toEqual(['Ā', 'lā', 'bó', 'yǔ'])
  })

  it('divide a leitura escrita junta', () => {
    expect(splitPinyin('不如说', 'bùrú shuō')).toEqual(['bù', 'rú', 'shuō'])
    expect(splitPinyin('难以想象', 'nányǐxiǎngxiàng')).toEqual(['nán', 'yǐ', 'xiǎng', 'xiàng'])
    expect(splitPinyin('致力于', 'zhìlìyú')).toEqual(['zhì', 'lì', 'yú'])
    expect(splitPinyin('绿色', 'lǜsè')).toEqual(['lǜ', 'sè'])
  })

  it('o 儿 da erização fica com o r', () => {
    expect(splitPinyin('胡同儿', 'hútòngr5')).toEqual(['hú', 'tòng', 'r'])
    expect(splitPinyin('不一会儿', 'bù yīhuǐr5')).toEqual(['bù', 'yī', 'huǐ', 'r'])
    expect(splitPinyin('差一点儿', 'chà yī diǎn r')).toEqual(['chà', 'yī', 'diǎn', 'r'])
  })

  it('não divide quando as sílabas não batem com os caracteres', () => {
    expect(splitPinyin('喜欢', 'xǐ')).toBeNull()
    expect(splitPinyin('卡拉OK', 'kǎlā OK')).toBeNull()
  })

  it('só o mandarim põe a leitura sobre o texto', () => {
    expect(zh.readingByCharacter).toBe(true)
    expect(zh.splitReading('喜欢', 'xǐ huan')).toEqual(['xǐ', 'huan'])
    expect(en.readingByCharacter).toBe(false)
    expect(en.splitReading('like', 'laɪk')).toBeNull()
  })
})

describe('caractere sabido (VUL-46)', () => {
  it('os caracteres das palavras sabidas, cada um na leitura daquela palavra', () => {
    const known = knownCharacters(zh, [{ term: '喜欢', reading: 'xǐ huan' }])
    expect([...known].sort()).toEqual([characterKey('喜', 'xǐ'), characterKey('欢', 'huan')].sort())
  })

  it('a dúvida tira o caractere do conjunto', () => {
    const known = knownCharacters(zh, [{ term: '喜欢', reading: 'xǐ huan' }], {
      doubts: [characterKey('欢', 'huan')],
    })
    expect(known.has(characterKey('喜', 'xǐ'))).toBe(true)
    expect(known.has(characterKey('欢', 'huan'))).toBe(false)
  })

  it('dá para pedir que o caractere apareça em mais palavras', () => {
    const words = [
      { term: '喜欢', reading: 'xǐ huan' },
      { term: '欢迎', reading: 'huān yíng' },
      { term: '喜爱', reading: 'xǐ ài' },
    ]
    const known = knownCharacters(zh, words, { minWords: 2 })
    expect([...known]).toEqual([characterKey('喜', 'xǐ')])
  })

  it('o inglês não tem caractere sabido', () => {
    expect(knownCharacters(en, [{ term: 'like', reading: 'laɪk' }]).size).toBe(0)
  })

  it('numa palavra, um caractere pode ficar sem leitura e o outro com', () => {
    const known = new Set([characterKey('喜', 'xǐ')])
    expect(characterReadings(zh, '喜欢', ['xǐ huan'], known)).toEqual([
      { char: '喜', reading: 'xǐ', hidden: true },
      { char: '欢', reading: 'huan', hidden: false },
    ])
  })

  it('o caractere de duas leituras só se esconde na leitura que a pessoa sabe', () => {
    const known = new Set([characterKey('行', 'xíng')])
    expect(characterReadings(zh, '行', ['háng'], known)?.[0]?.hidden).toBe(false)
    expect(characterReadings(zh, '行', ['xíng'], known)?.[0]?.hidden).toBe(true)
    // sem saber em que leitura está (palavra sem marca, duas leituras): mostra
    expect(characterReadings(zh, '行', ['xíng', 'háng'], known)?.[0]).toEqual({
      char: '行',
      reading: 'xíng',
      hidden: false,
    })
  })

  it('a palavra sem leitura no dicionário fica com a leitura de cada caractere, sem esconder', () => {
    const known = new Set([characterKey('喜', 'xǐ')])
    const single: Record<string, string> = { 喜: 'xǐ', 宝: 'bǎo' }
    expect(characterReadings(zh, '喜宝', [], known, (char) => single[char] ?? null)).toEqual([
      { char: '喜', reading: 'xǐ', hidden: false },
      { char: '宝', reading: 'bǎo', hidden: false },
    ])
  })

  it('no inglês não há leitura por caractere', () => {
    expect(characterReadings(en, 'like', ['laɪk'], new Set())).toBeNull()
  })
})

describe('o que aparece no leitor (VUL-46)', () => {
  const hidden: CharReading = { char: '喜', reading: 'xǐ', hidden: true }
  const fresh: CharReading = { char: '欢', reading: 'huan', hidden: false }

  it('só no que não sei: esconde o sabido, menos na palavra tocada', () => {
    expect(readingVisible(hidden, 'novos')).toBe(false)
    expect(readingVisible(fresh, 'novos')).toBe(true)
    expect(readingVisible(hidden, 'novos', { revealed: true })).toBe(true)
  })

  it('sempre mostra; nunca esconde, menos com o "Mostrar pinyin"', () => {
    expect(readingVisible(hidden, 'sempre')).toBe(true)
    expect(readingVisible(fresh, 'nunca')).toBe(false)
    expect(readingVisible(hidden, 'nunca', { showAll: true })).toBe(true)
    expect(readingOverText('nunca')).toBe(false)
    expect(readingOverText('nunca', true)).toBe(true)
  })

  it('caractere sem leitura não mostra nada', () => {
    expect(readingVisible({ char: '喜', reading: null, hidden: false }, 'sempre')).toBe(false)
  })
})
