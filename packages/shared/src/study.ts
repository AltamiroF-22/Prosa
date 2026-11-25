/** Tipos de fonte que o usuário pode colar. */
export const SOURCE_KINDS = ['texto', 'conversa', 'legenda'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

/**
 * Como uma palavra aparece no leitor, pelo estado do card do usuário:
 * marcada (tem card), alvo do treino (degrau ≥ 3), onde travou
 * (lapses ≥ 2) e dominada (degrau ≥ 5, sem cor).
 */
export const WORD_STATES = ['user', 'alvo', 'trava', 'dom'] as const
export type WordState = (typeof WORD_STATES)[number]

/**
 * As três respostas que o usuário pode dar a um card.
 */
export const REVIEW_ANSWERS = ['limpo', 'travei', 'nao_lembrei'] as const
export type ReviewAnswer = (typeof REVIEW_ANSWERS)[number]

/**
 * Degraus: qual exercício o card pede.
 * 1 reconhecer · 2 produção guiada · 3 transformação · 4 lacuna em contexto
 * novo · 5 produção livre · 6 fala sob pressão.
 */
export const STEPS = [1, 2, 3, 4, 5, 6] as const
export type Step = (typeof STEPS)[number]

export const STEP_LABELS: Record<Step, string> = {
  1: 'Reconhecer',
  2: 'Produção guiada',
  3: 'Transformação',
  4: 'Lacuna em contexto novo',
  5: 'Produção livre',
  6: 'Fala sob pressão',
}

export const MIN_STEP: Step = 1
/** Teto da revisão. O degrau 6 só é alcançado por cenário. */
export const MAX_REVIEW_STEP: Step = 5
