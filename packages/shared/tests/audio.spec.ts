import { describe, expect, it } from 'vitest'
import { getLanguageAdapter, speechPieces, speechSentences, type SpeechPiece } from '../src/index.js'

const en = getLanguageAdapter('en')
const zh = getLanguageAdapter('zh')

/** O texto de cada pedaço. */
const texts = (text: string, pieces: SpeechPiece[]) => pieces.map((p) => text.slice(p.start, p.end))

describe('speechPieces', () => {
  it('um pedaço por parágrafo, com a posição no texto inteiro', () => {
    const text = 'Title\nFirst paragraph. Two sentences.\n\nSecond one.'

    const pieces = speechPieces(en, text, 1000)

    expect(texts(text, pieces)).toEqual(['Title', 'First paragraph. Two sentences.', 'Second one.'])
    expect(pieces.map((p) => p.paragraph)).toEqual([0, 1, 2])
    expect(pieces[1]).toMatchObject({ start: 6, end: 37 })
  })

  it('sem espaços nas pontas, e nunca vazio', () => {
    const text = '  \r\n   Hi there.  \r\n\t\n  Bye. '

    const pieces = speechPieces(en, text, 1000)

    expect(texts(text, pieces)).toEqual(['Hi there.', 'Bye.'])
    expect(speechPieces(en, '  \n\n  ', 100)).toEqual([])
  })

  it('não corta o parágrafo nas frases quando ele cabe (o segmentador erra em "Dr. Lee")', () => {
    const text = "It's 7:45 a.m., and Dr. Lee still hasn't finished."

    expect(texts(text, speechPieces(en, text, 1000))).toEqual([text])
  })

  it('parágrafo maior que o limite: junta frases inteiras até o limite, no mesmo parágrafo', () => {
    const text = 'I like tea. She likes coffee. We all like water.\nNext.'

    const pieces = speechPieces(en, text, 30)

    expect(texts(text, pieces)).toEqual(['I like tea. She likes coffee.', 'We all like water.', 'Next.'])
    expect(pieces.map((p) => p.paragraph)).toEqual([0, 0, 1])
  })

  it('corta o mandarim nas frases, sem espaço entre elas', () => {
    const text = '我们去北京。你呢？我不知道。'

    expect(texts(text, speechPieces(zh, text, 7))).toEqual(['我们去北京。', '你呢？', '我不知道。'])
  })

  it('quebra uma frase maior que o limite, de preferência num espaço', () => {
    const text = 'one two three four five six seven'

    const pieces = speechPieces(en, text, 14)

    expect(texts(text, pieces)).toEqual(['one two three', 'four five six', 'seven'])
    for (const piece of pieces) expect(piece.end - piece.start).toBeLessThanOrEqual(14)
  })

  it('os pedaços seguem a ordem do texto e não se sobrepõem', () => {
    const text = 'A long sentence here. Another long one! And a third?\n\nShort.\nVery '.repeat(5)

    const pieces = speechPieces(en, text, 25)

    pieces.forEach((piece, index) => {
      expect(piece.end - piece.start).toBeLessThanOrEqual(25)
      expect(text.slice(piece.start, piece.end)).toBe(text.slice(piece.start, piece.end).trim())
      if (index > 0) expect(piece.start).toBeGreaterThanOrEqual(pieces[index - 1]!.end)
    })
  })
})

describe('speechSentences', () => {
  it('uma frase por pedaço, inteira, com o parágrafo e a posição no texto inteiro', () => {
    const text = 'Title\nFirst paragraph. Two sentences.\n\nSecond one.'

    const pieces = speechSentences(en, text, 1000)

    expect(texts(text, pieces)).toEqual(['Title', 'First paragraph.', 'Two sentences.', 'Second one.'])
    expect(pieces.map((p) => p.paragraph)).toEqual([0, 1, 1, 2])
    expect(pieces[2]).toMatchObject({ start: 23, end: 37 })
  })

  it('não junta frases curtas, mesmo cabendo no limite', () => {
    const text = 'I like tea. She likes coffee.'

    expect(texts(text, speechSentences(en, text, 1000))).toEqual(['I like tea.', 'She likes coffee.'])
  })

  it('corta o mandarim nas frases', () => {
    const text = '我们去北京。你呢？\n我不知道。'

    const pieces = speechSentences(zh, text, 1000)

    expect(texts(text, pieces)).toEqual(['我们去北京。', '你呢？', '我不知道。'])
    expect(pieces.map((p) => p.paragraph)).toEqual([0, 0, 1])
  })

  it('só quebra a frase maior que o limite', () => {
    const text = 'Short. One two three four five six seven'

    expect(texts(text, speechSentences(en, text, 14))).toEqual([
      'Short.',
      'One two three',
      'four five six',
      'seven',
    ])
  })

  it('sem espaços nas pontas, e nunca vazio', () => {
    expect(texts('  Hi.   Bye.  \n\n', speechSentences(en, '  Hi.   Bye.  \n\n', 100))).toEqual(['Hi.', 'Bye.'])
    expect(speechSentences(en, ' \n ', 100)).toEqual([])
  })
})
