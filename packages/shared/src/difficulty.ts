import type { LanguageAdapter } from './language/adapter.js'
import { UNSET_LEVEL, type LanguageLevel } from './level.js'

/**
 * A dificuldade de um texto para uma pessoa (VUL-49): quantas palavras dele
 * ela ainda não conhece e o nível delas no dicionário. É o contrário da
 * cobertura: lá conta o que ela já domina; aqui, o que ainda é novo.
 */
export const DIFFICULTY_BANDS = ['facil', 'no_ponto', 'dificil'] as const
export type DifficultyBand = (typeof DIFFICULTY_BANDS)[number]

export const DIFFICULTY_LABELS: Record<DifficultyBand, string> = {
  facil: 'fácil',
  no_ponto: 'no ponto',
  dificil: 'difícil',
}

/** Até quantos % de palavras novas o texto ainda se lê bem e ensina: "no ponto". */
export const IDEAL_NEW_PERCENT = 10
/** Até quantos % de palavras novas o texto é fácil (quase nada novo). */
export const EASY_NEW_PERCENT = 2
/** O nível do texto é o que cobre esta parte das palavras com nível. */
export const TEXT_LEVEL_SHARE = 0.9

/** Uma palavra do texto (contando repetições), como o servidor a vê. */
export interface DifficultyWord {
  /** O nível dela no dicionário (`adapter.wordLevels`); null fora dele. */
  level: string | null
  /** Se a pessoa já a conhece (ver `TextAnalyzer.difficulty`). */
  known: boolean
}

export interface TextDifficulty {
  wordCount: number
  /** Palavras (contando repetições) que a pessoa ainda não conhece. */
  newWords: number
  /** % de palavras novas, arredondado. */
  newPercent: number
  band: DifficultyBand
  /**
   * O nível do texto: o menor nível do dicionário que cobre
   * `TEXT_LEVEL_SHARE` das palavras com nível. Null: nenhuma tem nível.
   */
  level: string | null
  /** Quantas palavras de cada nível, na ordem de `adapter.wordLevels`. */
  levels: { level: string; words: number }[]
}

/**
 * Se a pessoa conhece uma palavra deste nível do dicionário só por ser do
 * nível dela (`adapter.assumedKnownLevel`). Nível não respondido: o padrão
 * (`UNSET_LEVEL`).
 */
export function isAssumedKnown(
  adapter: Pick<LanguageAdapter, 'wordLevels' | 'assumedKnownLevel'>,
  personLevel: LanguageLevel | null,
  wordLevel: string | null
) {
  if (wordLevel === null) return false
  const rank = adapter.wordLevels.indexOf(wordLevel)
  const limit = adapter.wordLevels.indexOf(adapter.assumedKnownLevel[personLevel ?? UNSET_LEVEL])
  return rank !== -1 && rank <= limit
}

export function difficultyBand(newWords: number, wordCount: number): DifficultyBand {
  if (wordCount === 0) return 'facil'
  const percent = (newWords / wordCount) * 100
  if (percent <= EASY_NEW_PERCENT) return 'facil'
  return percent <= IDEAL_NEW_PERCENT ? 'no_ponto' : 'dificil'
}

/** A dificuldade a partir das palavras do texto. Puro. */
export function textDifficulty(
  adapter: Pick<LanguageAdapter, 'wordLevels'>,
  words: DifficultyWord[]
): TextDifficulty {
  const wordCount = words.length
  const newWords = words.filter((word) => !word.known).length

  const counts = new Map(adapter.wordLevels.map((level) => [level, 0]))
  for (const word of words) {
    if (word.level !== null && counts.has(word.level)) {
      counts.set(word.level, counts.get(word.level)! + 1)
    }
  }
  const levels = adapter.wordLevels.map((level) => ({ level, words: counts.get(level)! }))

  const leveled = levels.reduce((sum, entry) => sum + entry.words, 0)
  let level: string | null = null
  let covered = 0
  for (const entry of levels) {
    if (leveled === 0) break
    covered += entry.words
    if (covered >= leveled * TEXT_LEVEL_SHARE) {
      level = entry.level
      break
    }
  }

  return {
    wordCount,
    newWords,
    newPercent: wordCount === 0 ? 0 : Math.round((newWords / wordCount) * 100),
    band: difficultyBand(newWords, wordCount),
    level,
    levels,
  }
}
