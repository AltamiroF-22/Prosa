import { describe, expect, it } from 'vitest'
import { consistentSuggestion, suggestionWithHelp } from '../src/index.js'

describe('a resposta sugerida pela correção', () => {
  it('fica de acordo com o veredito: certa não é "não lembrei", errada não é "limpo"', () => {
    expect(consistentSuggestion(true, 'limpo')).toBe('limpo')
    expect(consistentSuggestion(true, 'travei')).toBe('travei')
    expect(consistentSuggestion(true, 'nao_lembrei')).toBe('travei')
    expect(consistentSuggestion(false, 'limpo')).toBe('travei')
    expect(consistentSuggestion(false, 'travei')).toBe('travei')
    expect(consistentSuggestion(false, 'nao_lembrei')).toBe('nao_lembrei')
  })

  it('com ajuda, "saiu limpo" vira "travei" (o resto fica)', () => {
    expect(suggestionWithHelp('limpo', true)).toBe('travei')
    expect(suggestionWithHelp('limpo', false)).toBe('limpo')
    expect(suggestionWithHelp('nao_lembrei', true)).toBe('nao_lembrei')
  })
})
