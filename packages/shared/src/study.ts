/** Tipos de fonte que o usuário pode colar. */
export const SOURCE_KINDS = ['texto', 'conversa', 'legenda'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

/**
 * Como uma marca aparece no leitor, pelo card do sentido marcado: marcada
 * (tem card), alvo do treino (a tradução de uma frase dele está firme, ver
 * FIRM_STABILITY_DAYS), onde travou (os cards das frases dele somam 2
 * lapses ou mais) e sabida (a pessoa disse "já sei" neste sentido: sem cor, como o "já
 * dominada" do protótipo). Não existe "dominada" por palavra: o domínio é
 * do sentido.
 */
export const WORD_STATES = ['user', 'alvo', 'trava', 'sabida'] as const
export type WordState = (typeof WORD_STATES)[number]

/**
 * Uma palavra sem marca neste texto, mas com card de algum sentido (estudado
 * ou sabido): só um sublinhado leve e neutro. Sem marca, o app não sabe em
 * que sentido ela foi usada aqui, então ela nunca aparece como sabida.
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
 * As mudanças que um card da frase pode pedir (uma por card). Só nascem as
 * que cabem na frase: quem diz quais cabem é a IA, ao criar os cards, e o
 * servidor confere. As de cada idioma estão no LanguageAdapter
 * (`sentenceChanges`).
 */
export const SENTENCE_CHANGES = [
  'negativa',
  'afirmativa',
  'pergunta',
  'passado',
  'futuro',
  'present_perfect',
  'plural',
  'outro_sujeito',
  'infinitivo',
  'gerundio',
  'passiva',
  'discurso_indireto',
  'condicional',
] as const
export type SentenceChange = (typeof SENTENCE_CHANGES)[number]

export const SENTENCE_CHANGE_LABELS: Record<SentenceChange, string> = {
  negativa: 'Negativa',
  afirmativa: 'Afirmativa',
  pergunta: 'Pergunta',
  passado: 'Passado',
  futuro: 'Futuro',
  present_perfect: 'Present perfect',
  plural: 'Plural',
  outro_sujeito: 'Outro sujeito',
  infinitivo: 'To + verbo',
  gerundio: 'Verbo em -ing',
  passiva: 'Voz passiva',
  discurso_indireto: 'Discurso indireto',
  condicional: 'Condicional',
}

/**
 * Os tipos de card da frase. Uma frase marcada num sentido (a nota) vira
 * vários cards, e cada um treina UMA coisa, com o próprio FSRS: o que a
 * pessoa erra volta mais cedo, sozinho.
 * - `traduzir`: a frase de origem em português, para escrever no idioma;
 * - `mudanca`: a frase de origem com uma mudança (SENTENCE_CHANGES);
 * - `criar`: uma frase da pessoa com a palavra, no mesmo sentido (sem gabarito);
 * - `apresentar`: o primeiro contato com a frase nova (VUL-52), antes de
 *   qualquer outro card dela: a frase inteira, com o som e o significado,
 *   para copiar (escrevendo, vendo a frase) ou repetir em voz alta. Não tem
 *   FSRS nem data: feito uma vez, não volta. Só aparece com o andaime
 *   `primeiro_contato` ligado e enquanto a frase não começou.
 */
export const REVIEW_CARD_KINDS = ['traduzir', 'mudanca', 'criar', 'apresentar'] as const
export type ReviewCardKind = (typeof REVIEW_CARD_KINDS)[number]

export const REVIEW_CARD_KIND_LABELS: Record<ReviewCardKind, string> = {
  traduzir: 'Traduzir',
  mudanca: 'Mudança',
  criar: 'Criar',
  apresentar: 'Primeiro contato',
}

/** O nome curto de um card da frase: "Traduzir", "Negativa", "Criar". */
export function reviewCardLabel(card: { kind: ReviewCardKind; change: SentenceChange | null }) {
  return card.kind === 'mudanca' && card.change
    ? SENTENCE_CHANGE_LABELS[card.change]
    : REVIEW_CARD_KIND_LABELS[card.kind]
}

/**
 * A tradução de uma frase está firme quando o card de traduzir dela está em
 * revisão com estabilidade de pelo menos tantos dias. É o "alvo" do leitor e
 * o que conta na cobertura.
 */
export const FIRM_STABILITY_DAYS = 7
