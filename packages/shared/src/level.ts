import type { LanguageAdapter, LanguageCode, ReadingSystem } from './language/adapter.js'

/**
 * O nível da pessoa num idioma (VUL-44). Cada idioma tem o seu: dá para ser
 * iniciante no mandarim e avançado no inglês. O nível só escolhe o padrão
 * dos andaimes e do limite de novas; cada um pode ser trocado à mão.
 */
export const LANGUAGE_LEVELS = ['iniciante', 'intermediario', 'avancado'] as const
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number]

export const LANGUAGE_LEVEL_LABELS: Record<LanguageLevel, string> = {
  iniciante: 'Iniciante',
  intermediario: 'Intermediário',
  avancado: 'Avançado',
}

/**
 * Quem ainda não respondeu "Quanto você já sabe?" usa os padrões deste
 * nível até responder.
 */
export const UNSET_LEVEL: LanguageLevel = 'intermediario'

/**
 * As respostas da pergunta curta da primeira vez ("Quanto você já sabe?") e
 * o nível que cada uma dá.
 */
export const KNOWLEDGE_ANSWERS = ['nada', 'um_pouco', 'textos_simples', 'leio_bem'] as const
export type KnowledgeAnswer = (typeof KNOWLEDGE_ANSWERS)[number]

export const KNOWLEDGE_ANSWER_LABELS: Record<KnowledgeAnswer, string> = {
  nada: 'Nada',
  um_pouco: 'Um pouco',
  textos_simples: 'Leio textos simples',
  leio_bem: 'Leio bem',
}

export const LEVEL_OF_ANSWER: Record<KnowledgeAnswer, LanguageLevel> = {
  nada: 'iniciante',
  um_pouco: 'iniciante',
  textos_simples: 'intermediario',
  leio_bem: 'avancado',
}

/**
 * Os andaimes: o apoio que o iniciante precisa e que vira muleta para quem
 * já sabe. Cada um é ligado por uma issue do projeto "Modo iniciante":
 * - `leitura_no_texto`: a leitura (pinyin) sobre o texto do leitor (VUL-46);
 * - `significado_ao_tocar`: tocar na palavra mostra a leitura e o significado (VUL-47);
 * - `traducao_da_frase`: a tradução embaixo de cada frase do leitor (VUL-48);
 * - `primeiro_contato`: ver, ouvir e copiar a frase antes do primeiro traduzir (VUL-52);
 * - `resposta_na_leitura`: responder o traduzir na leitura (pinyin) (VUL-53);
 * - `frase_curta`: a IA propõe uma frase curta no lugar da longa (VUL-54);
 * - `pecas`: as palavras da resposta embaralhadas, para montar (VUL-55);
 * - `palavras_em_cores`: a cor do texto do leitor alterna de palavra em
 *   palavra, para ver onde cada uma começa no idioma sem espaço (VUL-58).
 *
 * Quais valem em cada idioma diz o `LanguageAdapter` (`scaffolds`).
 */
export const SCAFFOLDS = [
  'leitura_no_texto',
  'significado_ao_tocar',
  'traducao_da_frase',
  'primeiro_contato',
  'resposta_na_leitura',
  'frase_curta',
  'pecas',
  'palavras_em_cores',
] as const
export type Scaffold = (typeof SCAFFOLDS)[number]

/** Onde cada andaime aparece, para agrupar na tela Configurações. */
export const SCAFFOLD_PLACES: Record<Scaffold, 'leitor' | 'revisao'> = {
  leitura_no_texto: 'leitor',
  significado_ao_tocar: 'leitor',
  traducao_da_frase: 'leitor',
  primeiro_contato: 'revisao',
  resposta_na_leitura: 'revisao',
  frase_curta: 'revisao',
  pecas: 'revisao',
  palavras_em_cores: 'leitor',
}

const READING_NAMES: Record<ReadingSystem, string> = { ipa: 'IPA', pinyin: 'pinyin' }

/** O nome da leitura do idioma, em minúscula no meio da frase ("pinyin", "IPA"). */
export function readingName(adapter: LanguageAdapter) {
  return READING_NAMES[adapter.readingSystem]
}

/** O nome do andaime na tela, com a leitura do idioma ("Pinyin sobre o texto"). */
export function scaffoldLabel(scaffold: Scaffold, adapter: LanguageAdapter): string {
  const reading = READING_NAMES[adapter.readingSystem]
  const labels: Record<Scaffold, string> = {
    leitura_no_texto: `${capitalize(reading)} sobre o texto`,
    significado_ao_tocar: 'Tocar na palavra mostra o significado',
    traducao_da_frase: 'Tradução embaixo de cada frase',
    primeiro_contato: 'Primeiro contato com a frase nova (ver, ouvir e copiar)',
    resposta_na_leitura: `Responder em ${reading}`,
    frase_curta: 'Frase curta no lugar da frase longa',
    pecas: 'Peças para montar a frase',
    palavras_em_cores: 'Palavras em cores alternadas',
  }
  return labels[scaffold]
}

/**
 * O padrão de cada andaime em cada nível. O iniciante tem todos; o
 * intermediário fica com a leitura só no que ainda não sabe (VUL-46) e o
 * significado ao tocar; o avançado, com nenhum (o app como era antes). As
 * palavras em cores (VUL-58) ficam só no iniciante.
 */
const LEVEL_SCAFFOLDS: Record<LanguageLevel, readonly Scaffold[]> = {
  iniciante: SCAFFOLDS,
  intermediario: ['leitura_no_texto', 'significado_ao_tocar'],
  avancado: [],
}

/** Ligado ou desligado, por andaime. */
export type ScaffoldChoices = Partial<Record<Scaffold, boolean>>

export function isScaffold(value: unknown): value is Scaffold {
  return typeof value === 'string' && (SCAFFOLDS as readonly string[]).includes(value)
}

/**
 * Os andaimes ligados num idioma: o padrão do nível, trocado pelas escolhas
 * à mão. Andaime que não vale no idioma fica sempre desligado. É a única
 * regra de "está ligado?": a API e o front usam esta.
 */
export function activeScaffolds(
  adapter: LanguageAdapter,
  level: LanguageLevel | null,
  choices: ScaffoldChoices = {}
): Record<Scaffold, boolean> {
  const defaults = LEVEL_SCAFFOLDS[level ?? UNSET_LEVEL]
  const result = {} as Record<Scaffold, boolean>
  for (const scaffold of SCAFFOLDS) {
    const applies = adapter.scaffolds.includes(scaffold)
    result[scaffold] = applies && (choices[scaffold] ?? defaults.includes(scaffold))
  }
  return result
}

/** O padrão do andaime no nível (sem as escolhas à mão). */
export function scaffoldDefault(
  adapter: LanguageAdapter,
  level: LanguageLevel | null,
  scaffold: Scaffold
) {
  return activeScaffolds(adapter, level)[scaffold]
}

/**
 * Guarda só o que difere do padrão do nível: escolher à mão o mesmo valor do
 * padrão desfaz a escolha. Andaime que não vale no idioma sai.
 */
export function normalizeScaffoldChoices(
  adapter: LanguageAdapter,
  level: LanguageLevel | null,
  choices: ScaffoldChoices
): ScaffoldChoices {
  const defaults = activeScaffolds(adapter, level)
  const result: ScaffoldChoices = {}
  for (const scaffold of SCAFFOLDS) {
    const choice = choices[scaffold]
    if (choice === undefined || !adapter.scaffolds.includes(scaffold)) continue
    if (choice !== defaults[scaffold]) result[scaffold] = choice
  }
  return result
}

/**
 * Aplica um pedido de troca às escolhas à mão: `true`/`false` escolhe, `null`
 * volta ao padrão do nível. O que não veio no pedido fica como estava.
 */
export function applyScaffoldChanges(
  choices: ScaffoldChoices,
  changes: Partial<Record<Scaffold, boolean | null>>
): ScaffoldChoices {
  const result: ScaffoldChoices = {}
  for (const scaffold of SCAFFOLDS) {
    const change = changes[scaffold]
    const value = change === undefined ? choices[scaffold] : change
    if (typeof value === 'boolean') result[scaffold] = value
  }
  return result
}

/** O limite de frases novas por dia no nível, quando a pessoa não escolheu outro. */
export function defaultNewPerDay(adapter: LanguageAdapter, level: LanguageLevel | null) {
  return level === 'iniciante' ? adapter.beginnerNewPerDay : adapter.defaultNewPerDay
}

/** O maior limite de novas por dia que se pode escolher. */
export const MAX_NEW_PER_DAY = 500

/**
 * A configuração de um idioma da pessoa (`GET /language-settings`).
 * `level` nulo: ainda não respondeu "Quanto você já sabe?" (o front pergunta).
 */
export interface LanguageSettingsView {
  language: LanguageCode
  level: LanguageLevel | null
  /** O limite de novas por dia que vale agora. */
  newPerDay: number
  /** O limite que o nível daria; `newPerDay` difere quando a pessoa escolheu outro. */
  defaultNewPerDay: number
  /** Se o limite foi escolhido à mão. */
  newPerDayChosen: boolean
  /** Cada andaime que vale no idioma, ligado ou não (fora os que não valem). */
  scaffolds: Partial<Record<Scaffold, boolean>>
  /** Os andaimes trocados à mão (o resto segue o nível). */
  scaffoldChoices: ScaffoldChoices
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}
