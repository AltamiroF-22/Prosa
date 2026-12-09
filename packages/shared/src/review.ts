import type { LanguageCode } from './language/adapter.js'
import type { LexemeKind } from './dictionary.js'
import type { SenseView } from './reading.js'
import type { ReviewAnswer, ReviewCardKind, SentenceChange } from './study.js'

/**
 * A tela Revisão: a fila do dia, com os cards das frases. Uma frase marcada
 * num sentido (a nota) vira vários cards, um por coisa a treinar (traduzir,
 * cada mudança, criar), cada um com o próprio FSRS. O enunciado e a
 * referência foram escritos ao criar o card: a revisão não chama a IA.
 */

/** Por que o card está na fila (ver QueueService). */
export type ReviewReason = 'due' | 'new' | 'later'

/** Um card da fila, pronto para a tela. */
export interface ReviewItem {
  reason: ReviewReason
  card: {
    id: number
    kind: ReviewCardKind
    /** A mudança pedida, nos cards de mudança. */
    change: SentenceChange | null
    /** Estado do FSRS: 0 novo, 1 aprendendo, 2 revisão, 3 reaprendendo. */
    state: number
    reps: number
    lapses: number
    helpReveals: number
  }
  /** O card do sentido (o da palavra no leitor): a ajuda é pedida nele. */
  senseCardId: number
  exercise: {
    /** O pedido, em português ("Passe para a negativa"). */
    instruction: string
    /** O enunciado: a frase em português (traduzir) ou no idioma (mudança). */
    prompt: string
    /** A resposta de referência; null quando não há gabarito (criar). */
    reference: string | null
  }
  lexeme: { id: number; term: string; kind: LexemeKind }
  /** O sentido do card, com a definição no idioma da palavra (ou null). */
  sense: SenseView | null
  /** A leitura (IPA ou pinyin), mostrada depois de virar o card. */
  reading: string | null
  /** A frase de origem, com a posição da palavra nela (-1 quando não se acha). */
  sentence: { text: string; start: number; end: number }
  /** O baralho (o texto) de onde a frase veio. */
  deck: string | null
  /** Em quanto tempo o card volta, em minutos, para cada resposta. */
  intervals: Record<ReviewAnswer, number>
}

/** GET /review?language= */
export interface ReviewQueueView {
  language: LanguageCode
  /** Frases novas por dia (o limite conta frases, não cards). */
  newPerDay: number
  /** Frases novas que ainda cabem hoje. */
  newRemaining: number
  items: ReviewItem[]
}
