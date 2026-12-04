/** Tipos de fonte que o usuário pode colar. */
export const SOURCE_KINDS = ['texto', 'conversa', 'legenda'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

/**
 * Como uma marca aparece no leitor, pelo card do sentido marcado: marcada
 * (tem card), alvo do treino (degrau ≥ 3) e onde travou (lapses ≥ 2). Não
 * existe "dominada" por palavra: o domínio é do sentido, no histórico do
 * card.
 */
export const WORD_STATES = ['user', 'alvo', 'trava'] as const
export type WordState = (typeof WORD_STATES)[number]

/**
 * Uma palavra sem marca neste texto, mas com card de algum sentido: só um
 * sublinhado leve e neutro ("você já estudou um sentido desta palavra").
 */
export type TokenState = WordState | 'estudada'

/**
 * A análise de uma ocorrência: esperando a IA, com sentido, ou sem
 * análise (sem IA, ou a IA falhou: o usuário escolhe).
 */
export const OCCURRENCE_STATUSES = ['analisando', 'resolvida', 'sem_analise'] as const
export type OccurrenceStatus = (typeof OCCURRENCE_STATUSES)[number]

/**
 * As três respostas que o usuário pode dar a um card.
 */
export const REVIEW_ANSWERS = ['limpo', 'travei', 'nao_lembrei'] as const
export type ReviewAnswer = (typeof REVIEW_ANSWERS)[number]

/**
 * Degraus: qual exercício o card pede. Todos pedem esforço de produção.
 * 1 traduzir a frase de origem · 2 traduzir uma frase nova · 3 transformar
 * (uma mudança) · 4 reescrever (duas mudanças) · 5 produção livre · 6 fala
 * sob pressão.
 */
export const STEPS = [1, 2, 3, 4, 5, 6] as const
export type Step = (typeof STEPS)[number]

export const STEP_LABELS: Record<Step, string> = {
  1: 'Tradução da frase de origem',
  2: 'Tradução de frase nova',
  3: 'Transformação',
  4: 'Reescrita',
  5: 'Produção livre',
  6: 'Fala sob pressão',
}

export const MIN_STEP: Step = 1
/** Teto da revisão. O degrau 6 só é alcançado por cenário. */
export const MAX_REVIEW_STEP: Step = 5
