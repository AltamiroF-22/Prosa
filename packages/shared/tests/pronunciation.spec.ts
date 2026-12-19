import { describe, expect, it } from 'vitest'
import {
  getLanguageAdapter,
  locateWords,
  pronouncedWell,
  pronunciationLevel,
  soundToMention,
  weakestSound,
  type PronouncedSound,
} from '../src/index.js'

const en = getLanguageAdapter('en')
const zh = getLanguageAdapter('zh')

/** "θ:14 ɹ:28 i:100" → os sons. */
function sounds(spec: string): PronouncedSound[] {
  return spec.split(' ').map((pair) => {
    const [sound, score] = pair.split(':')
    return { sound: sound!, score: Number(score) }
  })
}

describe('nota de pronúncia (os números do teste da VUL-26 com o Azure)', () => {
  it('a voz americana sai bem, mesmo com o último som baixo', () => {
    // "want" e "will" na voz nativa: o fim da palavra sai baixo
    expect(pronunciationLevel(97, sounds('w:97 ɑ:97 n:97 t:37'), en)).toBe('bem')
    expect(pronunciationLevel(97, sounds('w:97 ɪ:97 l:50'), en)).toBe('bem')
  })

  it('"tree" por "three": a palavra passa de 76, mas o th de 9 decide', () => {
    expect(pronunciationLevel(76, sounds('θ:9 ɹ:28 i:89'), en)).toBe('treinar')
    expect(soundToMention(sounds('θ:9 ɹ:28 i:89'), en)).toEqual({ sound: 'θ', score: 9 })
  })

  it('"tchrí" com sotaque forte: palavra 94, th 33, mais ou menos', () => {
    expect(pronunciationLevel(94, sounds('θ:33 ɹ:54 i:96'), en)).toBe('mais_ou_menos')
  })

  it('"live" por "leave": o i longo de 55 deixa a palavra mais ou menos', () => {
    expect(pronunciationLevel(94, sounds('l:56 i:55 v:100'), en)).toBe('mais_ou_menos')
    expect(soundToMention(sounds('l:56 i:55 v:100'), en)?.sound).toBe('i')
  })

  it('a palavra baixa sem som baixo que conta comenta o pior som de todos', () => {
    // "after" 44: só o r do fim ficou baixo
    expect(pronunciationLevel(44, sounds('æ:100 f:90 t:80 ɚ:34'), en)).toBe('treinar')
    expect(soundToMention(sounds('æ:100 f:90 t:80 ɚ:34'), en)?.sound).toBe('ɚ')
    expect(soundToMention(sounds('æ:100 f:90 t:80 ɚ:90'), en)).toBeNull()
  })

  it('palavra de um som só: ele conta', () => {
    expect(weakestSound(sounds('aɪ:20'), en)).toEqual({ sound: 'aɪ', score: 20 })
    expect(pronunciationLevel(90, sounds('aɪ:20'), en)).toBe('treinar')
  })

  it('no mandarim cada som é uma sílaba: a última conta', () => {
    expect(weakestSound(sounds('bei3:97 jing1:20'), zh)).toEqual({ sound: 'jing1', score: 20 })
    expect(pronunciationLevel(90, sounds('bei3:97 jing1:20'), zh)).toBe('treinar')
  })
})

describe('locateWords', () => {
  it('acha cada palavra no texto, em ordem, sem maiúsculas nem ’', () => {
    const text = 'She doesn’t like the the coffee.'
    expect(locateWords(text, ['she', "doesn't", 'like', 'the', 'the', 'coffee'])).toEqual([
      { start: 0, end: 3 },
      { start: 4, end: 11 },
      { start: 12, end: 16 },
      { start: 17, end: 20 },
      { start: 21, end: 24 },
      { start: 25, end: 31 },
    ])
  })

  it('palavra que não está no texto fica com -1 e não atrapalha as seguintes', () => {
    expect(locateWords('I have three brothers', ['i', 'tree', 'brothers'])).toEqual([
      { start: 0, end: 1 },
      { start: -1, end: -1 },
      { start: 13, end: 21 },
    ])
  })

  it('funciona no mandarim, sem espaços', () => {
    expect(locateWords('我明天想去北京。', ['我', '明天', '北京'])).toEqual([
      { start: 0, end: 1 },
      { start: 1, end: 3 },
      { start: 5, end: 7 },
    ])
  })
})

describe('dica do som', () => {
  it('inglês: pelo IPA', () => {
    expect(en.soundGuide('θ')?.label).toBe('th')
    expect(en.soundGuide('θ')?.tip).toMatch(/entre os dentes/)
    expect(en.soundGuide('ʒ')).toBeNull()
  })

  it('mandarim: pela sílaba com o tom', () => {
    expect(zh.soundGuide('ming 2')).toEqual({
      label: 'ming (2º tom)',
      tip: 'Ouça a certa e confira o tom: o 2º tom sobe, como numa pergunta: “é?”.',
    })
    expect(zh.soundGuide('')).toBeNull()
  })
})

describe('a régua do primeiro contato (VUL-52)', () => {
  const word = (level: 'bem' | 'mais_ou_menos' | 'treinar') => ({
    word: 'x', start: 0, end: 1, score: 90, level, sound: null, offsetMs: 0, durationMs: 100,
  })

  it('só passa com todas as palavras bem; mais ou menos não passa', () => {
    expect(pronouncedWell({ words: [word('bem'), word('bem')] })).toBe(true)
    expect(pronouncedWell({ words: [word('bem'), word('mais_ou_menos')] })).toBe(false)
    expect(pronouncedWell({ words: [word('treinar')] })).toBe(false)
    expect(pronouncedWell({ words: [] })).toBe(false)
  })
})
