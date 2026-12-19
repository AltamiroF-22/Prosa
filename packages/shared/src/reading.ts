import type { CharReading } from './character_reading.js'
import type { TextDifficulty } from './difficulty.js'
import type { SourceOrigin } from './text_writing.js'
import type { GlossLang, LexemeKind } from './dictionary.js'
import type { LanguageCode, Token } from './language/adapter.js'
import type { OccurrenceStatus, SourceKind, TokenState, WordState } from './study.js'

/**
 * Respostas da API de fontes e do leitor. A API e o front usam os mesmos
 * tipos.
 */

/** Uma fonte na lista (GET /sources). */
export interface SourceSummary {
  id: number
  title: string
  kind: SourceKind
  url: string | null
  author: string | null
  createdAt: string
  textId: number
  wordCount: number
  /**
   * Cobertura aproximada: % das palavras do texto com card no degrau ≥ 3,
   * mais as marcadas como sabidas neste texto (no sentido certo).
   */
  coverage: number
  /** % lido. */
  progress: number
  /** O começo do texto, numa linha só, para a estante (ver `textExcerpt`). */
  excerpt: string
  /** Colado pela pessoa ou escrito pela IA no nível dela (VUL-50). */
  origin: SourceOrigin
  /** A dificuldade para esta pessoa, calculada na hora (VUL-49). */
  difficulty: TextDifficulty
}

/** Quantos caracteres do começo do texto a estante mostra. */
export const EXCERPT_CHARS = 360

/**
 * O começo do texto para a estante: as quebras de linha e os espaços
 * repetidos viram um espaço só e, se passar do limite, corta na última
 * palavra inteira (no mandarim, que não tem espaço, no limite) com "…".
 */
export function textExcerpt(body: string, max = EXCERPT_CHARS): string {
  const flat = body.replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  if (chars.length <= max) return flat
  const cut = chars.slice(0, max).join('')
  const space = cut.lastIndexOf(' ')
  const head = space >= max * 0.6 ? cut.slice(0, space) : cut
  return `${head.replace(/[\s,;:.–—-]+$/u, '')}…`
}

/**
 * Um token do texto, ligado ao lexema. `state` vem da marca deste texto
 * que cobre o token (o card do sentido marcado), ou é `estudada` quando a
 * palavra não está marcada aqui mas tem card de algum sentido.
 */
export interface AnalyzedToken extends Token {
  lexemeId: number | null
  /** A marca (ocorrência) deste texto que é exatamente este token. */
  markId: number | null
  state: TokenState | null
  /**
   * A leitura de cada caractere da palavra e se ela está escondida para esta
   * pessoa (VUL-46). Só no idioma com leitura sobre o texto (mandarim).
   */
  chars?: CharReading[] | null
}

/** Uma marca já feita neste texto (para pintar trechos). */
export interface TextMark {
  id: number
  cardId: number
  start: number
  end: number
  kind: LexemeKind
  state: WordState
  status: OccurrenceStatus
}

/** GET /texts/:id */
export interface TextView {
  text: {
    id: number
    sourceId: number
    language: LanguageCode
    title: string
    kind: SourceKind
    url: string | null
    author: string | null
    /** Exatamente como foi colado. */
    body: string
    wordCount: number
    progress: number
    /**
     * Cobertura aproximada (%): a palavra marcada aqui com o sentido sabido
     * conta; a sem marca conta pelo melhor card dela (degrau ≥ 3).
     */
    coverage: number
  }
  tokens: AnalyzedToken[]
  marks: TextMark[]
}

/**
 * Um sentido de uma palavra. `gloss` é a definição no próprio idioma da
 * palavra (inglês explicado em inglês), que aparece direto; a tradução
 * vem só pelo reveal, que é contado.
 */
export interface SenseView {
  id: number
  partOfSpeech: string | null
  /** Definição no idioma da palavra, ou null (mandarim: só há tradução). */
  gloss: string | null
  /** Sentido criado pela IA para este usuário (o dicionário não tinha). */
  isOwn: boolean
}

/**
 * O que a IA disse sobre o sentido neste texto. A explicação no idioma do
 * texto aparece direto; a em português, pelo reveal.
 */
export interface MarkAnalysis {
  /** Forma de dicionário (societies → society). */
  dictionaryForm: string | null
  register: string | null
  /** Explicação em contexto no idioma do texto, se houver (inglês). */
  explanation: string | null
  /** Trecho maior sugerido: nunca é aplicado sem o usuário aceitar. */
  suggestion: { start: number; end: number; text: string } | null
}

/**
 * Painel de uma marca (POST /texts/:id/marks e GET /occurrences/:id). A
 * leitura e as traduções não vêm aqui: só pelo pedido de ajuda (reveal),
 * que é contado.
 */
export interface MarkView {
  occurrence: {
    id: number
    start: number
    end: number
    sentence: string
    status: OccurrenceStatus
    /** Quem escolheu o sentido: a escolha do usuário sempre vence a da IA. */
    senseChosenBy: 'ia' | 'usuario' | null
    /** A pessoa disse "já sei" nesta marca: o sentido dela fica sabido. */
    known: boolean
  }
  /** O sentido neste texto; null = "sentido a definir". */
  sense: SenseView | null
  analysis: MarkAnalysis | null
  card: {
    id: number
    state: WordState
    helpReveals: number
    archived: boolean
    /** O sentido está sabido: o card saiu da fila, com o histórico. */
    known: boolean
  }
  lexeme: {
    id: number
    term: string
    kind: LexemeKind
    /** Lexema criado pelo usuário (o dicionário não tinha). */
    isOwn: boolean
    /** Definições no próprio idioma (inglês explicado em inglês): aparecem direto. */
    definitions: string[]
    hasReading: boolean
    hasTranslation: boolean
  }
}

export const HELP_KINDS = ['reading', 'translation'] as const
export type HelpKind = (typeof HELP_KINDS)[number]

/** POST /cards/:id/reveal */
export interface RevealResult {
  cardId: number
  helpReveals: number
  what: HelpKind
  readings: { reading: string; isPrimary: boolean }[]
  translations: { lang: GlossLang; definition: string }[]
  /** A explicação em contexto em outro idioma (em português; no mandarim, também em inglês). */
  explanations: { lang: GlossLang; text: string }[]
}

/** GET /occurrences/:id/senses: os sentidos possíveis da palavra marcada. */
export interface SenseChoice extends SenseView {
  reading: string | null
  /** A tradução do sentido (en no mandarim, pt quando houver). */
  translation: string | null
  current: boolean
}

/** DELETE /occurrences/:id: o que aconteceu com o card. */
export interface UnmarkResult {
  occurrenceId: number
  /** deleted: sem outra ocorrência e sem revisão; archived: tinha revisão; kept: ainda tem ocorrências. */
  card: 'deleted' | 'archived' | 'kept'
}

/** Um card na tela Baralhos: o sentido e as frases onde apareceu. */
export interface DeckCardView {
  card: {
    id: number
    state: WordState
    archived: boolean
    /** "Já sei" neste sentido: fora da fila; "Voltar a estudar" desfaz. */
    known: boolean
    /** Quantos cards das frases deste sentido estão na revisão. */
    reviewCards: number
  }
  lexeme: { id: number; term: string; kind: LexemeKind }
  sense: SenseView | null
  /** Tradução do sentido, para a tela de baralhos (não é leitura). */
  translation: string | null
  occurrences: { id: number; textId: number; sentence: string; status: OccurrenceStatus }[]
}

/** GET /decks?language=: um baralho por texto. */
export interface DeckView {
  id: number
  textId: number
  name: string
  language: LanguageCode
  cards: DeckCardView[]
}

/**
 * GET /texts/:id/definition: consultar a palavra (ou o trecho) pelo menu,
 * sem marcar. Nada é gravado: não cria card nem ocorrência e não chama a IA.
 * A leitura (IPA, pinyin) não vem aqui: continua sob pedido, como no painel.
 */
export interface DefinitionView {
  /** A palavra ou o trecho, ajustado às bordas das palavras. */
  term: { text: string; start: number; end: number }
  /** O lexema que o usuário enxerga com esse termo; null: o dicionário não tem. */
  lexeme: { id: number; term: string; kind: LexemeKind; isOwn: boolean } | null
  /**
   * Os sentidos com definição no próprio idioma (inglês: WordNet), na ordem
   * do dicionário, com a classe gramatical. Vazio: não há definição.
   */
  senses: { partOfSpeech: string | null; gloss: string }[]
  /**
   * O que o toque na palavra mostra (VUL-47, andaime `significado_ao_tocar`).
   * Só vem quando foi pedido (`glance=true`); null: o andaime está desligado.
   */
  glance?: GlanceView | null
}

/**
 * O balão do toque na palavra (VUL-47): a leitura e o significado curto do
 * sentido mais comum. Não escolhe o sentido da frase: com mais de um,
 * `otherSenses` avisa, e quem acha o da frase é "Traduzir a palavra" ou a
 * marca.
 */
export interface GlanceView {
  /** A leitura (pinyin ou IPA) do sentido mais comum; null: o dicionário não tem. */
  reading: string | null
  /**
   * O significado curto do sentido mais comum: em português (`pt`) ou, sem
   * ele, o do dicionário em inglês (`en`). null: não há.
   */
  meaning: { lang: GlossLang; text: string } | null
  /** A palavra tem outros sentidos (ou outras leituras). */
  otherSenses: boolean
}

/**
 * O que o menu do leitor traduz para o português:
 * - `palavra`: a palavra (ou o trecho) no sentido da frase;
 * - `frase`: a frase inteira em que ela aparece.
 */
export const TRANSLATION_SCOPES = ['palavra', 'frase'] as const
export type TranslationScope = (typeof TRANSLATION_SCOPES)[number]

/**
 * POST /texts/:id/word-translation: a palavra (ou o trecho) traduzida no
 * sentido da frase, para a leitura rápida. A frase vai para a IA só como
 * contexto.
 */
export interface WordTranslationView {
  /** A palavra ou o trecho, com a posição no texto. */
  term: { text: string; start: number; end: number }
  sentence: { text: string; start: number; end: number }
  translation: string
  /** true quando a tradução já estava guardada: nada foi gasto. */
  cached: boolean
}

/** POST /texts/:id/translation: a frase em que o trecho aparece, traduzida para o português. */
export interface SentenceTranslationView {
  /** A frase, com a posição no texto (o trecho que cruza frases leva todas). */
  sentence: { text: string; start: number; end: number }
  translation: string
  /** true quando a tradução já estava guardada: nada foi gasto. */
  cached: boolean
}

/**
 * Uma frase do texto no modo "com apoio" (VUL-48): a posição no texto e a
 * tradução em português, ou null enquanto ela não foi traduzida.
 */
export interface TextSentence {
  start: number
  end: number
  translation: string | null
}

/**
 * GET e POST /texts/:id/sentence-translations: as frases do texto, com a
 * tradução embaixo de cada uma.
 * - GET: todas as frases, com o que já está traduzido (sem IA);
 * - POST (`charStart`, `charEnd`: a página aberta e a seguinte): traduz as
 *   frases do trecho que faltam, numa chamada só, e devolve as do trecho.
 *   `more` diz que ficaram frases do trecho para o próximo pedido (o
 *   limite de cada chamada).
 */
export interface SentenceTranslationsView {
  textId: number
  sentences: TextSentence[]
  more: boolean
}

/**
 * Por que a palavra ou a frase não foi traduzida:
 * - `nao_configurado`: sem chave de IA (nem do usuário, nem do app);
 * - `limite_usuario`: o limite de gasto do dia com a chave do app;
 * - `teto_mensal`: o teto do mês do app;
 * - `indisponivel`: as chaves falharam (sem crédito, provedor fora) ou a IA não deu uma tradução válida.
 */
export const TRANSLATION_ERROR_CODES = [
  'nao_configurado',
  'limite_usuario',
  'teto_mensal',
  'indisponivel',
] as const
export type TranslationErrorCode = (typeof TRANSLATION_ERROR_CODES)[number]

/** Corpo do erro das traduções do leitor (429 nos limites, 503 no resto). */
export interface TranslationUnavailable {
  code: TranslationErrorCode
  message: string
}
