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
    /**
     * As dicas, na ordem em que são dadas, uma de cada vez (VUL-36). Depois
     * da última, a próxima ajuda é a resposta inteira (conferir). Vazia no
     * criar, que não tem gabarito.
     */
    hints: ReviewHint[]
  }
  lexeme: { id: number; term: string; kind: LexemeKind }
  /** O sentido do card, com a definição no idioma da palavra (ou null). */
  sense: SenseView | null
  /** A leitura (IPA ou pinyin), mostrada depois de virar o card. */
  reading: string | null
  /** A frase de origem, com a posição da palavra nela (-1 quando não se acha). */
  sentence: { text: string; start: number; end: number }
  /**
   * A frase de origem em português, só no primeiro contato (`apresentar`,
   * VUL-52), em que ela faz parte do card. Nos outros vem null: lá ela é o
   * enunciado do traduzir ou uma ajuda pedida (e contada).
   */
  translation: string | null
  /**
   * As palavras da frase, cada uma com a leitura do dicionário (pinyin ou
   * IPA), só no primeiro contato (VUL-52): tocar numa palavra ouve só ela, e
   * a leitura fica escondida até a pessoa pedir (conta como ajuda). Nos
   * outros cards vem null. A separação em palavras é do servidor (no
   * mandarim, o jieba só roda lá).
   */
  words: ReviewWord[] | null
  /** O baralho (o texto) de onde a frase veio. */
  deck: string | null
  /** Em quanto tempo o card volta, em minutos, para cada resposta. */
  intervals: Record<ReviewAnswer, number>
}

/** Uma palavra da frase do primeiro contato, com a posição na frase. */
export interface ReviewWord {
  start: number
  end: number
  /** A leitura (pinyin ou IPA); null quando o dicionário não tem. */
  reading: string | null
}

/**
 * O tipo de cada dica, na ordem em que vêm:
 * - `gramatica`: uma pista de gramática ("o passado de go é irregular"),
 *   escrita pela IA ao criar o card;
 * - `comeco`: o começo da resposta ("I w…");
 * - `palavra`: a palavra do card como entra na resposta, quando ela estava
 *   escondida (no traduzir, ou flexionada numa mudança: "went").
 */
export const REVIEW_HINT_KINDS = ['gramatica', 'comeco', 'palavra'] as const
export type ReviewHintKind = (typeof REVIEW_HINT_KINDS)[number]

/** Quantas dicas um card dá, no máximo, antes da resposta inteira. */
export const MAX_REVIEW_HINTS = REVIEW_HINT_KINDS.length

/**
 * Uma dica do card. Pedir não chama a IA nem o servidor: elas vêm com o
 * card. Toda dica conta como ajuda (com ela, "saiu limpo" vale "travei").
 */
export interface ReviewHint {
  kind: ReviewHintKind
  text: string
}

/**
 * POST /review/cards/:id/translation: o "Pedir tradução" de um card da
 * revisão. Conta como ajuda (no card do sentido), como o reveal.
 */
export interface ReviewTranslationView {
  /**
   * A palavra (ou o trecho) como está na frase e a tradução dela no sentido
   * da frase; `translation` é null quando a IA não deu.
   */
  term: { text: string; translation: string | null }
  /**
   * A frase de origem em português. null no traduzir (lá ela já é o
   * enunciado) ou quando não houve tradução.
   */
  sentence: string | null
  /** Quantas ajudas o card do sentido soma, já com esta. */
  helpReveals: number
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

/**
 * A resposta é exatamente a referência? Só tira os espaços das pontas (e
 * junta os repetidos no meio) e ignora maiúsculas: qualquer outra diferença
 * (pontuação, uma letra) vai para a correção da IA.
 */
export function exactAnswer(reference: string | null, typed: string): boolean {
  if (!reference) return false
  const plain = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
  const want = plain(reference)
  return want.length > 0 && want === plain(typed)
}

/**
 * POST /review/cards/:id/correction: a correção do que a pessoa escreveu.
 * Igual à referência (`exactAnswer`), volta sem chamar a IA. Ela só aponta;
 * quem diz como saiu (limpo, travei, não lembrei) continua sendo a pessoa.
 */
export interface ReviewCorrectionView {
  /** Igual à referência: a IA não foi chamada. */
  exact: boolean
  /** A resposta serve (certa, mesmo diferente da referência). */
  correct: boolean
  /** O que a pessoa escreveu, corrigido com o mínimo de mudanças. */
  corrected: string
  /** Cada erro, na ordem da frase (vazio quando está certa). */
  mistakes: ReviewMistake[]
  /** Uma observação a mais, em português (quase sempre vazia). */
  tip: string
  /**
   * A resposta que a correção sugere (o botão em destaque). Só sugere:
   * quem escolhe é a pessoa. Certa: limpo ou travei; errada: travei ou não
   * lembrei. Igual à referência: limpo.
   */
  suggested: ReviewAnswer
}

/**
 * A sugestão de acordo com o veredito: certa nunca é "não lembrei", e
 * errada nunca é "saiu limpo" (nos dois casos, vira "travei").
 */
export function consistentSuggestion(correct: boolean, suggested: ReviewAnswer): ReviewAnswer {
  if (correct && suggested === 'nao_lembrei') return 'travei'
  if (!correct && suggested === 'limpo') return 'travei'
  return suggested
}

/** O botão em destaque: com ajuda, "saiu limpo" vale "travei" (como no motor). */
export function suggestionWithHelp(suggested: ReviewAnswer, helpUsed: boolean): ReviewAnswer {
  return helpUsed && suggested === 'limpo' ? 'travei' : suggested
}

/** Um erro da resposta: o trecho errado, o que vai no lugar e por quê. */
export interface ReviewMistake {
  /** O trecho como a pessoa escreveu (vazio: faltou algo). */
  wrong: string
  /** O que entra no lugar (vazio: o trecho sai). */
  right: string
  /** O motivo, em português. */
  why: string
}
