import type { LanguageLevel, Scaffold } from '../level.js'
import type { SoundGuide } from '../pronunciation.js'
import type { SentenceChange } from '../study.js'

/**
 * Idiomas que o Prosa conhece. Um idioma novo entra aqui e ganha um
 * adapter em ./registry.ts; nenhum outro lugar do sistema muda.
 */
export const LANGUAGE_CODES = ['en', 'zh'] as const
export type LanguageCode = (typeof LANGUAGE_CODES)[number]

export type ReadingSystem = 'ipa' | 'pinyin'

/**
 * Um pedaço do texto: palavra estudável ou o que fica entre elas
 * (espaço, pontuação, número). `start` é inclusivo e `end` exclusivo,
 * em posições do texto original; juntos, os tokens cobrem o texto inteiro.
 */
export interface Token {
  text: string
  start: number
  end: number
  isWord: boolean
}

/** O que uma mudança da frase pede, explicado em português, com um exemplo. */
export interface ChangeGuide {
  /** O que ela é, em português simples. */
  what: string
  /** Como se faz no idioma. */
  how: string
  example: { from: string; to: string }
}

/** Corta um texto em pedaços na ordem em que aparecem (ex.: o jieba). */
export type WordSegmenter = (text: string) => string[]

/**
 * Tudo que muda por idioma fica atrás desta interface. Fora dela não
 * existe `if (lang === 'zh')`: quem precisa de comportamento por idioma
 * pede o adapter com getLanguageAdapter() e chama um destes métodos.
 */
export interface LanguageAdapter {
  readonly code: LanguageCode
  /** Nome do idioma como aparece no seletor da interface. */
  readonly label: string
  /** Nome do idioma em português, no meio de uma frase ("Escreva em inglês"). */
  readonly ptName: string
  /** Locale BCP 47: escolhe a voz do navegador e o corte de frases. */
  readonly locale: string
  /** Velocidade da voz do navegador ao ouvir uma palavra ou frase (1 = normal). */
  readonly speechRate: number
  /**
   * Vozes do navegador aceitas, em ordem de preferência (prefixos BCP 47).
   * Ex.: o mandarim aceita zh-CN e zh-TW, mas não zh-HK (cantonês).
   */
  readonly voiceLocales: readonly string[]
  /** Frase curta para ouvir uma voz gerada antes de escolher (tela Configurações). */
  readonly voiceSample: string
  readonly readingSystem: ReadingSystem
  /** Limite padrão de frases novas por dia, quando o usuário não escolheu outro. */
  readonly defaultNewPerDay: number
  /** O limite padrão de frases novas por dia no nível iniciante (menor). */
  readonly beginnerNewPerDay: number
  /**
   * Os andaimes do modo iniciante que fazem sentido neste idioma (VUL-44).
   * Ex.: a leitura sobre o texto e a resposta na leitura valem no mandarim
   * (pinyin), não no inglês (IPA). Fora da lista, o andaime fica desligado.
   */
  readonly scaffolds: readonly Scaffold[]
  /**
   * Se tokens vizinhos que juntos formam uma palavra do dicionário devem
   * virar um token só (mandarim: o dicionário ganha da segmentação).
   */
  readonly mergesWithDictionary: boolean
  /**
   * As mudanças que viram card numa frase deste idioma (negativa, passado…).
   * A IA diz quais cabem em cada frase, só dentre estas. Vazio: a frase só
   * vira os cards de traduzir e criar.
   */
  readonly sentenceChanges: readonly SentenceChange[]
  /**
   * O que é cada mudança e como se faz neste idioma (o "?" da Revisão), para
   * quem não conhece o nome nem em português. Mudança sem guia não mostra o "?".
   */
  readonly changeGuides: Partial<Record<SentenceChange, ChangeGuide>>
  /**
   * Na nota de pronúncia (VUL-40), o último som da palavra não conta (ver
   * SoundRules, em pronunciation.ts).
   */
  readonly skipLastSound: boolean
  /**
   * Se a leitura pode ir sobre cada caractere do texto (VUL-46): o pinyin
   * sobre o 喜 e o 欢. O IPA do inglês não vai sobre o texto.
   */
  readonly readingByCharacter: boolean
  /**
   * Os níveis das palavras do dicionário, do mais fácil ao mais difícil, como
   * o dicionário os guarda em `lexemes.level` (HSK no mandarim, CEFR no
   * inglês). A dificuldade do texto (VUL-49) os usa.
   */
  readonly wordLevels: readonly string[]
  /**
   * Até que nível do dicionário a pessoa de cada nível já conhece as palavras
   * comuns, na dificuldade do texto (VUL-49). Sem isso, quem acabou de chegar
   * veria todo texto 100% novo.
   */
  readonly assumedKnownLevel: Record<LanguageLevel, string>

  /** Como separar o texto em palavras, com a posição de cada uma. */
  tokenize(text: string): Token[]
  /**
   * Gravação humana da palavra, relativa a /audio/ no front (ex.: zh/cmn-了解.mp3),
   * ou null se o idioma não tem gravações. O arquivo pode não existir: quem toca
   * cai para a voz do navegador.
   */
  wordAudioPath(term: string): string | null
  /** Chave para achar o termo no dicionário (ex.: "The" e "the" são o mesmo). */
  normalize(term: string): string
  /**
   * A leitura do dicionário dividida por caractere, na ordem
   * (喜欢 + "xǐ huan" → ["xǐ", "huan"]); null quando não se divide (o
   * idioma não tem leitura por caractere, ou as sílabas não batem).
   */
  splitReading(term: string, reading: string): string[] | null
  /** Qual é a leitura da palavra (IPA ou pinyin); null se desconhecida. */
  reading(word: string): string | null
  /**
   * Se a resposta digitada bate com a esperada, sem contar maiúsculas,
   * pontuação e espaços. É só um sinal para quem responde: quem diz se saiu
   * limpo é a pessoa.
   */
  matchesAnswer(expected: string, typed: string): boolean
  /** Um link para ouvir a palavra em vídeos reais (abre em outra aba), ou null. */
  realLifeUrl(term: string): string | null
  /**
   * O nome e a dica em português de um som que saiu mal na nota de pronúncia
   * (IPA no inglês, sílaba com tom no mandarim), ou null se não há dica.
   */
  soundGuide(sound: string): SoundGuide | null
  /** Um nível de `wordLevels` como aparece na tela ("HSK 7–9", "B1"). */
  levelLabel(level: string): string
  /**
   * As formas de base prováveis de uma palavra flexionada (já normalizada),
   * na ordem em que se tentam: "cats" → "cat", "went" → "go". Não é
   * lematização: só acha o nível e o card de uma palavra que o dicionário
   * não tem como veio, na dificuldade do texto (VUL-49). Vazio: não há.
   */
  baseForms(word: string): string[]
}

/** Lançado pelos métodos que ainda não existem. */
export class NotImplementedError extends Error {
  constructor(language: LanguageCode, method: string) {
    super(`LanguageAdapter "${language}": ${method}() ainda não foi implementado`)
    this.name = 'NotImplementedError'
  }
}

/**
 * A forma de comparar respostas: minúsculas, apóstrofo reto e sem
 * pontuação, símbolos nem espaços ("It’s fine." e "its fine" batem).
 */
export function looseAnswer(text: string) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[\p{P}\p{S}\s]/gu, '')
}

/**
 * Monta os tokens a partir de pedaços já cortados, achando a posição de
 * cada um no texto original. Os trechos que sobrarem entre pedaços viram
 * tokens que não são palavra, para os tokens cobrirem o texto inteiro.
 */
export function tokensFromPieces(
  text: string,
  pieces: string[],
  isWord: (piece: string) => boolean
): Token[] {
  const tokens: Token[] = []
  let cursor = 0

  for (const piece of pieces) {
    if (piece === '') continue
    const at = text.indexOf(piece, cursor)
    if (at === -1) continue
    if (at > cursor) {
      tokens.push({ text: text.slice(cursor, at), start: cursor, end: at, isWord: false })
    }
    tokens.push({ text: piece, start: at, end: at + piece.length, isWord: isWord(piece) })
    cursor = at + piece.length
  }

  if (cursor < text.length) {
    tokens.push({ text: text.slice(cursor), start: cursor, end: text.length, isWord: false })
  }

  return tokens
}

/**
 * A frase do texto que contém o trecho [start, end). Se o trecho cruza
 * frases, devolve todas as que ele toca. O corte usa o locale do adapter.
 */
export function sentenceAround(
  adapter: LanguageAdapter,
  text: string,
  start: number,
  end: number
): { text: string; start: number; end: number } {
  const segmenter = new Intl.Segmenter(adapter.locale, { granularity: 'sentence' })
  let from = -1
  let to = -1

  for (const { segment, index } of segmenter.segment(text)) {
    const segmentEnd = index + segment.length
    if (segmentEnd > start && index < end) {
      if (from === -1) from = index
      to = segmentEnd
    }
  }

  if (from === -1) {
    from = start
    to = end
  }

  // tira espaços e quebras de linha das pontas, mantendo as posições certas
  const raw = text.slice(from, to)
  const leading = raw.length - raw.trimStart().length
  const trimmed = raw.trim()
  return { text: trimmed, start: from + leading, end: from + leading + trimmed.length }
}

/**
 * As frases do texto, em ordem, cortadas como o `sentenceAround` corta
 * (o mesmo Intl.Segmenter no texto inteiro, sem os espaços das pontas): a
 * frase de uma palavra é sempre uma destas. Ficam de fora as que não têm
 * letra nem número (um travessão sozinho, uma linha de pontos).
 */
export function textSentences(
  adapter: Pick<LanguageAdapter, 'locale'>,
  text: string
): { start: number; end: number }[] {
  const segmenter = new Intl.Segmenter(adapter.locale, { granularity: 'sentence' })
  const sentences: { start: number; end: number }[] = []
  for (const { segment, index } of segmenter.segment(text)) {
    const trimmed = segment.trim()
    if (!/[\p{L}\p{N}]/u.test(trimmed)) continue
    const start = index + (segment.length - segment.trimStart().length)
    sentences.push({ start, end: start + trimmed.length })
  }
  return sentences
}
