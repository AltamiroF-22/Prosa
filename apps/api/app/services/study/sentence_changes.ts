import type { LexemeKind, SentenceChange } from '@prosa/shared'

/**
 * Os enunciados dos cards da frase, em português. Código puro.
 *
 * Algumas mudanças precisam de um detalhe que a IA escolhe para a frase:
 * o novo sujeito ("she") e o começo do discurso indireto ("He said").
 */
export const CHANGES_WITH_DETAIL: readonly SentenceChange[] = ['outro_sujeito', 'discurso_indireto']

const INSTRUCTIONS: Record<SentenceChange, (detail: string | null) => string> = {
  negativa: () => 'Passe para a negativa',
  afirmativa: () => 'Passe para a afirmativa',
  pergunta: () => 'Passe para pergunta',
  passado: () => 'Passe para o passado',
  futuro: () => 'Passe para o futuro',
  present_perfect: () => 'Passe para o present perfect',
  plural: () => 'Passe para o plural',
  outro_sujeito: (detail) => `Troque o sujeito por “${detail}”`,
  infinitivo: () => 'Reescreva usando to + verbo',
  gerundio: () => 'Reescreva usando o verbo em -ing',
  passiva: () => 'Passe para a voz passiva',
  discurso_indireto: (detail) => `Passe para o discurso indireto, começando com “${detail}”`,
  condicional: () => 'Passe para o condicional',
}

/** "Passe para a negativa", "Troque o sujeito por “she”". */
export function changeInstruction(change: SentenceChange, detail: string | null) {
  return INSTRUCTIONS[change](detail)
}

/** O card de traduzir: "Traduza para o inglês". */
export function translateInstruction(ptName: string) {
  return `Traduza para o ${ptName}`
}

/** O card de criar: uma frase da pessoa, com a palavra no mesmo sentido. */
export function createInstruction(kind: LexemeKind) {
  const what = kind === 'phrase' || kind === 'chunk' ? 'o trecho' : 'a palavra'
  return `Escreva uma frase sua com ${what}, neste sentido`
}

/** O enunciado do card de criar: "like — gostar". */
export function createPrompt(term: string, gloss: string | null) {
  return gloss ? `${term} — ${gloss}` : term
}

/** O primeiro contato com a frase nova (VUL-52): a frase inteira, para copiar. */
export const PRESENT_INSTRUCTION = 'Leia, ouça e copie a frase'

/**
 * A ordem dos cards dentro da nota: o primeiro contato antes de tudo,
 * traduzir, as mudanças na ordem da lista, criar por último.
 */
export const POSITION = {
  apresentar: -1,
  traduzir: 0,
  mudanca: (index: number) => 1 + index,
  criar: 100,
}
