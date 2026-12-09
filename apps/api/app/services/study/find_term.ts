/** Minúsculas e apóstrofo reto, sem mudar o comprimento (as posições valem no original). */
function foldCase(text: string) {
  return text.replace(/’/g, "'").toLowerCase()
}

/** Onde o termo aparece na frase, sem contar maiúsculas; null se não aparece. */
export function findTerm(sentence: string, term: string): { start: number; end: number } | null {
  const needle = foldCase(term.trim())
  if (!needle) return null
  const haystack = foldCase(sentence)
  // o comprimento só se mantém quando o toLowerCase não mexe nele
  if (haystack.length !== sentence.length) return null
  const start = haystack.indexOf(needle)
  return start === -1 ? null : { start, end: start + needle.length }
}
