/**
 * Avaliar a pronúncia, palavra por palavra (VUL-40). Depois de responder
 * falando, a gravação vai de novo ao servidor (em WAV), que pede ao provedor
 * (o Azure) a nota de cada palavra e de cada som contra o que o app
 * entendeu, e descarta a gravação. É só retorno: não muda a data do card.
 */

/**
 * Como a palavra saiu: `bem`, `mais_ou_menos` ou `treinar` (precisa
 * treinar). Ver pronunciationLevel.
 */
export const PRONUNCIATION_LEVELS = ['bem', 'mais_ou_menos', 'treinar'] as const
export type PronunciationLevel = (typeof PRONUNCIATION_LEVELS)[number]

/**
 * Um som da palavra e a nota dele, de 0 a 100. No inglês é o fonema em IPA
 * ("θ", "i"); no mandarim, a sílaba com o tom ("ming 2").
 */
export interface PronouncedSound {
  sound: string
  score: number
}

/** O que dizer sobre um som: o nome dele para quem não conhece fonética e a dica. */
export interface SoundGuide {
  /** Como o som aparece na tela: "th", "i longo". */
  label: string
  /** Uma dica curta em português sobre como fazer o som. */
  tip: string
}

/** Uma palavra avaliada. */
export interface PronouncedWord {
  /** A palavra como está no texto avaliado. */
  word: string
  /** Onde ela está no texto avaliado (`text.slice(start, end)`); -1 se não deu para achar. */
  start: number
  end: number
  /** A nota da palavra, de 0 a 100. */
  score: number
  level: PronunciationLevel
  /** O som que pesou (o pior dentre os que contam), se ficou abaixo do esperado. */
  sound: (PronouncedSound & Partial<SoundGuide>) | null
  /** Onde a palavra está na gravação, em ms: para ouvir só ela. */
  offsetMs: number
  durationMs: number
}

/** POST /speech/pronunciations: a nota de cada palavra do que a pessoa disse. */
export interface PronunciationView {
  /** O texto avaliado (o que o app entendeu da gravação). */
  text: string
  /** A nota geral, de 0 a 100. */
  score: number
  words: PronouncedWord[]
  provider: string
}

/** O texto avaliado mais longo aceito. */
export const MAX_PRONUNCIATION_TEXT = 500

/**
 * Abaixo disto a palavra (ou um som dela) não saiu bem. Calibrado no teste
 * da VUL-26 (scripts/vul-26-stt/RESULTADOS.md): com estes números, nenhuma
 * palavra da voz americana fica marcada, e "tree", "tchrí" e "live" ficam.
 */
const WORD_OK = 80
const WORD_POOR = 60
const SOUND_OK = 60
const SOUND_POOR = 30

/** Como contar os sons de uma palavra (vem do LanguageAdapter). */
export interface SoundRules {
  /**
   * O último som não conta (só quando a palavra tem mais de um). No inglês,
   * o último fonema (o t de "want", o l de "will") sai baixo até na voz
   * nativa, que solta pouco o fim da palavra.
   */
  skipLastSound: boolean
}

/** O som que conta numa palavra: o pior (fora o último, se o idioma pede). */
export function weakestSound(
  sounds: readonly PronouncedSound[],
  rules: SoundRules
): PronouncedSound | null {
  const counted = rules.skipLastSound && sounds.length > 1 ? sounds.slice(0, -1) : sounds
  let weakest: PronouncedSound | null = null
  for (const sound of counted) if (!weakest || sound.score < weakest.score) weakest = sound
  return weakest
}

/**
 * Como a palavra saiu, pela nota dela e pelo pior som que conta. A nota da
 * palavra é a média dos sons e dilui um som errado ("tree" por "three":
 * palavra 76, th 9), então o som também decide.
 */
export function pronunciationLevel(
  score: number,
  sounds: readonly PronouncedSound[],
  rules: SoundRules
): PronunciationLevel {
  const sound = weakestSound(sounds, rules)?.score ?? 100
  if (score < WORD_POOR || sound < SOUND_POOR) return 'treinar'
  if (score < WORD_OK || sound < SOUND_OK) return 'mais_ou_menos'
  return 'bem'
}

/**
 * O som para comentar na palavra: o pior que conta, se ficou baixo; senão
 * o pior de todos (a palavra foi mal por outro motivo). Null se nenhum som
 * ficou baixo.
 */
export function soundToMention(
  sounds: readonly PronouncedSound[],
  rules: SoundRules
): PronouncedSound | null {
  const weakest = weakestSound(sounds, rules)
  if (weakest && weakest.score < SOUND_OK) return weakest
  let lowest: PronouncedSound | null = null
  for (const sound of sounds) if (!lowest || sound.score < lowest.score) lowest = sound
  return lowest && lowest.score < SOUND_OK ? lowest : null
}

/**
 * Onde cada palavra avaliada está no texto, na ordem. O provedor devolve as
 * palavras sem pontuação e em minúsculas; a busca ignora maiúsculas e o ’.
 * Palavra que não se acha fica com -1 (aparece na lista, sem posição).
 */
export function locateWords(text: string, words: readonly string[]) {
  const haystack = foldForSearch(text)
  let cursor = 0
  return words.map((word) => {
    const needle = foldForSearch(word)
    const at = needle ? haystack.indexOf(needle, cursor) : -1
    if (at < 0) return { start: -1, end: -1 }
    cursor = at + needle.length
    return { start: at, end: at + needle.length }
  })
}

/** Minúsculas e ’ → ', mantendo o tamanho do texto (as posições valem no original). */
function foldForSearch(text: string) {
  return Array.from(text, (char) => {
    const lower = char === '’' ? "'" : char.toLowerCase()
    return lower.length === char.length ? lower : char
  }).join('')
}

/**
 * A régua do primeiro contato (VUL-52): a frase repetida em voz alta só vale
 * quando TODAS as palavras saíram `bem`. "Mais ou menos" não passa: quem
 * está começando treina o som certo desde a primeira vez.
 */
export function pronouncedWell(view: Pick<PronunciationView, 'words'>): boolean {
  return view.words.length > 0 && view.words.every((word) => word.level === 'bem')
}
