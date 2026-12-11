import { describe, expect, it } from 'vitest'
import { textExcerpt } from '../src/index.js'

describe('o começo do texto na estante', () => {
  it('junta as linhas e os espaços repetidos numa linha só', () => {
    expect(textExcerpt('People talk a lot.\n\nTrust is  built slowly.  ')).toBe(
      'People talk a lot. Trust is built slowly.'
    )
  })

  it('corta na última palavra inteira, sem pontuação solta, com "…"', () => {
    expect(textExcerpt('Rather than attempting to predict, every possible consequence', 30)).toBe(
      'Rather than attempting to…'
    )
    expect(textExcerpt('one two three, four five', 15)).toBe('one two three…')
  })

  it('sem espaço (mandarim), corta no limite', () => {
    expect(textExcerpt('我们今天去北京大学看朋友', 5)).toBe('我们今天去…')
  })
})
