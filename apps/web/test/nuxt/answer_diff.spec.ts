import { describe, expect, it } from 'vitest'
import { answerDiff } from '~/utils/answerDiff'

const marked = (pieces: { text: string; changed: boolean }[]) =>
  pieces.filter((piece) => piece.changed).map((piece) => piece.text)

describe('answerDiff', () => {
  it('marca o que estava errado e o que a correção pôs, palavra e pontuação', () => {
    const typed = 'You dont need to look at bigger picture she explained'
    const corrected = '"You don’t need to look at the bigger picture," she explained.'

    const diff = answerDiff(typed, corrected, 'en-US')

    expect(marked(diff.typed)).toEqual(['dont'])
    expect(marked(diff.corrected)).toEqual(['"', 'don’t', 'the', ',"', '.'])
    // os pedaços juntos são o texto inteiro, sem perder nem ganhar espaço
    expect(diff.typed.map((piece) => piece.text).join('')).toBe(typed)
    expect(diff.corrected.map((piece) => piece.text).join('')).toBe(corrected)
  })

  it('maiúsculas e o apóstrofo curvo não contam como erro', () => {
    const diff = answerDiff("you don't know", 'You don’t know', 'en-US')
    expect(marked(diff.typed)).toEqual([])
    expect(marked(diff.corrected)).toEqual([])
  })

  it('trechos trocados lado a lado saem num pedaço só', () => {
    const diff = answerDiff('look to general board', 'look at the bigger picture', 'en-US')
    expect(marked(diff.typed)).toEqual(['to general board'])
    expect(marked(diff.corrected)).toEqual(['at the bigger picture'])
  })
})
