import {
  looseAnswer,
  type LanguageAdapter,
  type ReviewCardKind,
  type ReviewHint,
} from '@prosa/shared'
import { findTerm } from '#services/study/find_term'

/**
 * As dicas de um card da frase (VUL-36), puras: entram o card e o adapter
 * do idioma, saem as dicas na ordem em que são dadas. Pedir uma dica não
 * chama a IA: a pista de gramática foi escrita junto com a referência, e o
 * resto sai da referência.
 *
 * 1. `gramatica`: a pista guardada, quando existe e não entrega a resposta;
 * 2. `comeco`: a primeira palavra e a primeira letra da segunda ("I w…");
 * 3. `palavra`: a palavra do card como entra na resposta, quando ela estava
 *    escondida: no traduzir (o enunciado é em português) e na mudança que a
 *    flexiona ("went" para "go"). Fica de fora se o começo já a mostrou.
 *
 * Sem referência (criar), não há dica: a próxima ajuda seria a resposta.
 */
export interface HintCard {
  kind: ReviewCardKind
  reference: string | null
  grammarHint: string | null
  termInReference: string | null
  /** A palavra como aparece na frase de origem (a nota). */
  noteTerm: string
}

export function reviewHints(card: HintCard, adapter: LanguageAdapter): ReviewHint[] {
  // no primeiro contato (VUL-52) a frase inteira está na tela: não há o que dar aos poucos
  if (card.kind === 'apresentar') return []
  const reference = card.reference?.trim()
  if (!reference) return []
  const hints: ReviewHint[] = []

  const grammar = card.grammarHint?.trim()
  if (grammar && !givesAway(grammar, reference)) hints.push({ kind: 'gramatica', text: grammar })

  const start = startOf(reference, adapter)
  if (start) hints.push({ kind: 'comeco', text: `${start}…` })

  const word = hiddenWord(card)
  if (word && !(start && findTerm(start, word))) hints.push({ kind: 'palavra', text: word })

  return hints
}

/** A pista que traz a resposta inteira não é pista. */
export function givesAway(hint: string, reference: string) {
  const answer = looseAnswer(reference)
  return answer.length > 0 && looseAnswer(hint).includes(answer)
}

/**
 * O começo da resposta: até a primeira letra (o primeiro caractere, no
 * mandarim) da segunda palavra. Uma palavra só: a primeira letra dela.
 * null quando não há o que mostrar sem entregar tudo.
 */
export function startOf(reference: string, adapter: LanguageAdapter): string | null {
  const words = adapter.tokenize(reference).filter((token) => token.isWord)
  if (words.length === 0) return null
  const target = words.length === 1 ? words[0] : words[1]
  const first = firstGrapheme(target.text, adapter.locale)
  if (words.length === 1 && first === target.text) return null
  return reference.slice(0, target.start) + first
}

function firstGrapheme(text: string, locale: string) {
  const [first] = new Intl.Segmenter(locale, { granularity: 'grapheme' }).segment(text)
  return first?.segment ?? text
}

function hiddenWord(card: HintCard): string | null {
  if (card.kind === 'traduzir') return card.termInReference ?? card.noteTerm
  if (card.kind === 'mudanca' && card.termInReference) {
    // a mesma forma da frase a mudar já está no enunciado
    return looseAnswer(card.termInReference) === looseAnswer(card.noteTerm)
      ? null
      : card.termInReference
  }
  return null
}

/**
 * A palavra aparece no texto como palavra inteira (sem contar maiúsculas):
 * "go" está em "o passado de go", não em "algo".
 */
export function containsWord(text: string, word: string) {
  const needle = word.trim().replace(/’/g, "'")
  if (!needle) return false
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').test(
    text.replace(/’/g, "'")
  )
}
