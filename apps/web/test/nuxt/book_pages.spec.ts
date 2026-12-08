import { describe, expect, it } from 'vitest'
import { parseReaderSettings, READER_DEFAULTS } from '~/composables/useReaderSettings'
import {
  bookLayout,
  columnOf,
  spreadForProgress,
  spreadOf,
  spreadPages,
  spreadProgress,
} from '~/utils/bookPages'

/**
 * As contas do livro aberto. Duas páginas de 400 px com uma lombada de
 * 40 px: a largura visível é 840, cada virada anda 880 (840 + 40) e cada
 * página, 440.
 */
const two = { width: 840, gap: 40, perSpread: 2 }
const one = { width: 400, gap: 40, perSpread: 1 }

describe('o livro aberto: páginas e viradas', () => {
  it('acha a página e a dupla de cada palavra pela posição dela', () => {
    expect(spreadOf(0, two)).toBe(0)
    expect(spreadOf(440, two)).toBe(0) // a página da direita
    expect(spreadOf(880, two)).toBe(1)
    expect(columnOf(440, two)).toBe(1)
    expect(columnOf(1320, two)).toBe(3)
    // o arredondamento do navegador pode pôr a coluna meio px antes
    expect(spreadOf(879.5, two)).toBe(1)
    expect(spreadOf(1320, one)).toBe(3)
  })

  it('conta as páginas e as duplas, com a última dupla podendo ter uma página só', () => {
    expect(bookLayout(0, two)).toEqual({ columns: 1, spreads: 1 })
    expect(bookLayout(440, two)).toEqual({ columns: 2, spreads: 1 })
    expect(bookLayout(880, two)).toEqual({ columns: 3, spreads: 2 })
    expect(spreadPages(1, 3, 2)).toEqual({ first: 3, last: 3 })
    expect(spreadPages(0, 3, 2)).toEqual({ first: 1, last: 2 })
    expect(spreadPages(2, 3, 1)).toEqual({ first: 3, last: 3 })
  })

  it('o progresso vem da dupla mais adiante, e reabrir volta para ela', () => {
    expect(spreadProgress(0, 1)).toBe(100)
    expect(spreadProgress(0, 4)).toBe(25)
    expect(spreadProgress(3, 4)).toBe(100)
    expect(spreadForProgress(50, 4)).toBe(1)
    expect(spreadForProgress(0, 4)).toBe(0)
    // lido até o fim: abre do começo
    expect(spreadForProgress(100, 4)).toBe(0)
    // as páginas mudaram (outra letra): nunca passa da última
    expect(spreadForProgress(99, 2)).toBe(1)
  })
})

describe('os ajustes do leitor guardados', () => {
  it('confere cada campo e volta ao padrão no que não serve', () => {
    expect(parseReaderSettings(null)).toEqual(READER_DEFAULTS)
    expect(parseReaderSettings('não é json')).toEqual(READER_DEFAULTS)
    expect(
      parseReaderSettings(JSON.stringify({ fontScale: 999, lineHeight: 'folgada', font: 'comic', pages: 'duas' }))
    ).toEqual({ ...READER_DEFAULTS, fontScale: 160, lineHeight: 'folgada', pages: 'duas' })
    expect(parseReaderSettings(JSON.stringify({ fontScale: 114 })).fontScale).toBe(110)
  })
})
