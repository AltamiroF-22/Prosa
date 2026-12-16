import { describe, expect, it } from 'vitest'
import {
  KNOWLEDGE_ANSWERS,
  LEVEL_OF_ANSWER,
  SCAFFOLDS,
  activeScaffolds,
  applyScaffoldChanges,
  defaultNewPerDay,
  getLanguageAdapter,
  listLanguageAdapters,
  normalizeScaffoldChoices,
  scaffoldLabel,
} from '../src/index.js'

const en = getLanguageAdapter('en')
const zh = getLanguageAdapter('zh')

describe('nível e andaimes (VUL-44)', () => {
  it('cada resposta da pergunta dá um nível', () => {
    expect(KNOWLEDGE_ANSWERS.map((answer) => LEVEL_OF_ANSWER[answer])).toEqual([
      'iniciante',
      'iniciante',
      'intermediario',
      'avancado',
    ])
  })

  it('o iniciante tem todos os andaimes que valem no idioma', () => {
    const scaffolds = activeScaffolds(zh, 'iniciante')
    expect(SCAFFOLDS.every((scaffold) => scaffolds[scaffold])).toBe(true)
  })

  it('o avançado não tem nenhum andaime', () => {
    const scaffolds = activeScaffolds(zh, 'avancado')
    expect(SCAFFOLDS.some((scaffold) => scaffolds[scaffold])).toBe(false)
  })

  it('a leitura sobre o texto e a resposta na leitura não valem no inglês', () => {
    const scaffolds = activeScaffolds(en, 'iniciante', { leitura_no_texto: true })
    expect(scaffolds.leitura_no_texto).toBe(false)
    expect(scaffolds.resposta_na_leitura).toBe(false)
    expect(scaffolds.pecas).toBe(true)
  })

  it('a escolha à mão vence o padrão do nível', () => {
    const scaffolds = activeScaffolds(zh, 'avancado', { pecas: true })
    expect(scaffolds.pecas).toBe(true)
    expect(activeScaffolds(zh, 'iniciante', { pecas: false }).pecas).toBe(false)
  })

  it('as palavras em cores: só no iniciante e só no idioma sem espaço (VUL-58)', () => {
    expect(activeScaffolds(zh, 'iniciante').palavras_em_cores).toBe(true)
    expect(activeScaffolds(zh, 'intermediario').palavras_em_cores).toBe(false)
    expect(activeScaffolds(zh, 'avancado').palavras_em_cores).toBe(false)
    expect(activeScaffolds(zh, null).palavras_em_cores).toBe(false)
    const english = activeScaffolds(en, 'iniciante', { palavras_em_cores: true })
    expect(english.palavras_em_cores).toBe(false)
    expect(scaffoldLabel('palavras_em_cores', zh)).toBe('Palavras em cores alternadas')
  })

  it('sem nível respondido, valem os padrões do intermediário', () => {
    expect(activeScaffolds(zh, null)).toEqual(activeScaffolds(zh, 'intermediario'))
  })

  it('guarda só a escolha que difere do padrão do nível', () => {
    expect(
      normalizeScaffoldChoices(zh, 'iniciante', { pecas: true, frase_curta: false })
    ).toEqual({ frase_curta: false })
    expect(normalizeScaffoldChoices(en, 'avancado', { leitura_no_texto: true })).toEqual({})
  })

  it('o iniciante tem um limite menor de novas por dia', () => {
    expect(defaultNewPerDay(zh, 'iniciante')).toBe(5)
    expect(defaultNewPerDay(en, 'iniciante')).toBe(10)
    expect(defaultNewPerDay(zh, 'avancado')).toBe(zh.defaultNewPerDay)
    expect(defaultNewPerDay(en, null)).toBe(en.defaultNewPerDay)
    for (const adapter of listLanguageAdapters()) {
      expect(adapter.beginnerNewPerDay).toBeLessThan(adapter.defaultNewPerDay)
    }
  })

  it('o nome do andaime usa a leitura do idioma', () => {
    expect(scaffoldLabel('leitura_no_texto', zh)).toBe('Pinyin sobre o texto')
    expect(scaffoldLabel('resposta_na_leitura', zh)).toBe('Responder em pinyin')
  })
})

describe('applyScaffoldChanges', () => {
  it('escolhe, volta ao padrão com nulo e mantém o que não veio', () => {
    expect(
      applyScaffoldChanges({ pecas: false, frase_curta: true }, { pecas: null, primeiro_contato: false })
    ).toEqual({ frase_curta: true, primeiro_contato: false })
    expect(applyScaffoldChanges({ pecas: false }, { pecas: undefined })).toEqual({ pecas: false })
  })
})
