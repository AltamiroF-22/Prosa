import { describe, expect, it } from 'vitest'
import { getLanguageAdapter, splitForSpeech } from '../src/index.js'

const en = getLanguageAdapter('en')
const zh = getLanguageAdapter('zh')

describe('splitForSpeech', () => {
  it('junta frases inteiras até o limite', () => {
    const text = 'I like tea. She likes coffee. We all like water.'

    expect(splitForSpeech(en, text, 30)).toEqual(['I like tea. She likes coffee.', 'We all like water.'])
    expect(splitForSpeech(en, text, 500)).toEqual([text])
  })

  it('corta o mandarim nas frases, sem espaço entre elas', () => {
    expect(splitForSpeech(zh, '我们去北京。你呢？我不知道。', 7)).toEqual([
      '我们去北京。',
      '你呢？',
      '我不知道。',
    ])
  })

  it('quebra uma frase maior que o limite, de preferência num espaço', () => {
    const chunks = splitForSpeech(en, 'one two three four five six seven', 14)

    expect(chunks).toEqual(['one two three', 'four five six', 'seven'])
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(14)
  })

  it('nunca devolve pedaço vazio', () => {
    expect(splitForSpeech(en, '  \n\n  ', 100)).toEqual([])
    expect(splitForSpeech(en, 'Hi.\n\n\nBye.', 4)).toEqual(['Hi.', 'Bye.'])
  })
})
