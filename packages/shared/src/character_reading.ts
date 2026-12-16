import type { LanguageAdapter } from './language/adapter.js'

/**
 * A leitura sobre o texto, caractere por caractere (VUL-46): o pinyin
 * aparece pequeno sobre cada caractere, menos nos que a pessoa já sabe.
 * Conforme ela aprende, ele some, um caractere de cada vez (喜 sem, 欢 com).
 *
 * As regras ficam aqui, puras: a API decide o que está escondido e o front
 * decide o que mostrar, pela opção do "Aa" e pelo "Mostrar pinyin".
 */

/** Um caractere de uma palavra do texto e a leitura dele ali. */
export interface CharReading {
  char: string
  /** A leitura do caractere nesta palavra (do dicionário); null: não se sabe. */
  reading: string | null
  /** A pessoa já sabe o caractere nesta leitura: a leitura fica escondida. */
  hidden: boolean
}

/**
 * A opção do "Aa":
 * - `novos`: só no que a pessoa ainda não sabe (o padrão do iniciante e do intermediário);
 * - `sempre`: em todo caractere;
 * - `nunca`: só os caracteres (o padrão do avançado, o leitor de antes).
 */
export const READING_OVER_TEXT_MODES = ['novos', 'sempre', 'nunca'] as const
export type ReadingOverTextMode = (typeof READING_OVER_TEXT_MODES)[number]

/**
 * Por quantos dias a leitura de um caractere sabido volta a aparecer depois
 * que a pessoa a pede (o sinal de dúvida), se uma revisão boa da palavra não
 * vier antes.
 */
export const READING_DOUBT_DAYS = 7

/**
 * Em quantas palavras diferentes, firmes ou sabidas, o caractere precisa
 * aparecer (na mesma leitura) para contar como sabido. Dá para pedir mais
 * (2, por exemplo) sem mudar o resto.
 */
export const KNOWN_CHARACTER_MIN_WORDS = 1

/** A chave de um caractere numa leitura: 行|xíng e 行|háng são outras. */
export function characterKey(char: string, reading: string) {
  return `${char.normalize('NFC')}|${reading.normalize('NFC').toLowerCase()}`
}

/** Uma palavra que a pessoa sabe numa leitura: a tradução está firme, ou ela disse "já sei". */
export interface KnownWord {
  term: string
  reading: string
}

/**
 * Os caracteres sabidos (chaves de `characterKey`): os que aparecem em
 * `minWords` palavras sabidas ou mais, na mesma leitura. As dúvidas (a
 * pessoa pediu a leitura de um caractere sabido) saem do conjunto.
 */
export function knownCharacters(
  adapter: LanguageAdapter,
  words: KnownWord[],
  { doubts = [], minWords = KNOWN_CHARACTER_MIN_WORDS }: { doubts?: string[]; minWords?: number } = {}
): Set<string> {
  if (!adapter.readingByCharacter) return new Set()
  const termsByKey = new Map<string, Set<string>>()
  for (const word of words) {
    const syllables = adapter.splitReading(word.term, word.reading)
    if (!syllables) continue
    Array.from(word.term.normalize('NFC')).forEach((char, index) => {
      const key = characterKey(char, syllables[index]!)
      termsByKey.set(key, (termsByKey.get(key) ?? new Set()).add(word.term))
    })
  }
  const doubted = new Set(doubts)
  const known = new Set<string>()
  for (const [key, terms] of termsByKey) {
    if (terms.size >= minWords && !doubted.has(key)) known.add(key)
  }
  return known
}

/**
 * A leitura de cada caractere de uma palavra do texto.
 *
 * - `readings`: as leituras possíveis da palavra, a do texto primeiro (a do
 *   sentido marcado aqui, ou a principal do dicionário). A primeira é a que
 *   aparece. O caractere só se esconde quando a pessoa o sabe em TODAS as
 *   leituras possíveis: sem saber em que leitura ele está, na dúvida, mostra.
 * - `fallback`: a leitura de um caractere sozinho, quando a palavra não tem
 *   leitura que se divida (o dicionário não tem a palavra). Esse caractere
 *   fica sempre com a leitura, sem esconder.
 *
 * null quando o idioma não põe a leitura sobre o texto.
 */
export function characterReadings(
  adapter: LanguageAdapter,
  term: string,
  readings: string[],
  known: ReadonlySet<string>,
  fallback: (char: string) => string | null = () => null
): CharReading[] | null {
  if (!adapter.readingByCharacter) return null
  const chars = Array.from(term.normalize('NFC'))
  const split = readings
    .map((reading) => adapter.splitReading(term, reading))
    .filter((syllables): syllables is string[] => syllables !== null)

  if (split.length === 0) {
    return chars.map((char) => ({ char, reading: fallback(char), hidden: false }))
  }
  return chars.map((char, index) => ({
    char,
    reading: split[0]![index]!,
    hidden: split.every((syllables) => known.has(characterKey(char, syllables[index]!))),
  }))
}

/**
 * Se a leitura do caractere aparece agora: `showAll` é o "Mostrar pinyin"
 * (segurando, ou ligado), e `revealed`, a palavra que a pessoa tocou.
 */
export function readingVisible(
  char: CharReading,
  mode: ReadingOverTextMode,
  { showAll = false, revealed = false }: { showAll?: boolean; revealed?: boolean } = {}
) {
  if (char.reading === null) return false
  if (showAll || mode === 'sempre') return true
  if (mode === 'nunca') return false
  return !char.hidden || revealed
}

/** Se a palavra tem a leitura sobre o texto (as letras, com ou sem pinyin à vista). */
export function readingOverText(mode: ReadingOverTextMode, showAll = false) {
  return showAll || mode !== 'nunca'
}
