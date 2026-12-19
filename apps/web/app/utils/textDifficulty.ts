import {
  DIFFICULTY_LABELS,
  IDEAL_NEW_PERCENT,
  type LanguageAdapter,
  type LanguageLevel,
  type TextDifficulty,
} from '@prosa/shared'

/**
 * Os textos da dificuldade do texto (VUL-49), na estante e ao colar. O
 * número vem pronto do servidor; aqui só se escreve.
 */

/** O selo da estante: "fácil", "no ponto" ou "difícil". */
export function difficultyLabel(difficulty: TextDifficulty) {
  return DIFFICULTY_LABELS[difficulty.band]
}

/** "92% conhecidas · A2" (o nível só quando há). */
export function difficultyDetail(difficulty: TextDifficulty, adapter: LanguageAdapter) {
  const known = `${100 - difficulty.newPercent}% conhecidas`
  return difficulty.level ? `${known} · ${adapter.levelLabel(difficulty.level)}` : known
}

/** A frase do aviso ao colar, antes de salvar. */
export function difficultyMessage(
  difficulty: TextDifficulty,
  adapter: LanguageAdapter,
  level: LanguageLevel | null
) {
  const percent = `${difficulty.newPercent}% de palavras novas para você`
  const textLevel = difficulty.level ? ` Nível do texto: ${adapter.levelLabel(difficulty.level)}.` : ''
  if (difficulty.band === 'dificil') {
    const goal = level === 'iniciante' ? 'Para começar' : 'Para aprender lendo'
    return `Este texto tem ${percent}. ${goal}, o ideal é até ~${IDEAL_NEW_PERCENT}%.${textLevel}`
  }
  if (difficulty.band === 'no_ponto') {
    return `No ponto para você: ${percent}.${textLevel}`
  }
  return `Fácil para você: ${percent}.${textLevel}`
}
