import type { LanguageCode } from './language/adapter.js'

/**
 * O texto escrito pela IA no nível da pessoa (VUL-50): quem ainda não tem o
 * que colar pede um texto sobre um tema, e ele vira uma fonte comum.
 */

/** De onde veio o texto de uma fonte: colado pela pessoa ou escrito pela IA. */
export const SOURCE_ORIGINS = ['colado', 'ia'] as const
export type SourceOrigin = (typeof SOURCE_ORIGINS)[number]

/** Os temas que a pessoa escolhe; `surpresa` deixa a IA escolher. */
export const TEXT_TOPICS = [
  'surpresa',
  'dia_a_dia',
  'comida',
  'familia',
  'trabalho',
  'escola',
  'viagem',
  'compras',
  'tempo_livre',
  'cidade',
  'saude',
] as const
export type TextTopic = (typeof TEXT_TOPICS)[number]

export const TEXT_TOPIC_LABELS: Record<TextTopic, string> = {
  surpresa: 'Surpresa',
  dia_a_dia: 'Dia a dia',
  comida: 'Comida',
  familia: 'Família',
  trabalho: 'Trabalho',
  escola: 'Escola',
  viagem: 'Viagem',
  compras: 'Compras',
  tempo_livre: 'Tempo livre',
  cidade: 'Cidade',
  saude: 'Saúde',
}

export const TEXT_LENGTHS = ['curto', 'medio'] as const
export type TextLength = (typeof TEXT_LENGTHS)[number]

export const TEXT_LENGTH_LABELS: Record<TextLength, string> = {
  curto: 'Curto',
  medio: 'Médio',
}

/** Quantas palavras (como o `TextAnalyzer` conta) cada tamanho pede. */
export const TEXT_LENGTH_WORDS: Record<TextLength, number> = {
  curto: 40,
  medio: 100,
}

/** `POST /sources/write`: o pedido do texto. */
export interface WriteTextRequest {
  language: LanguageCode
  topic: TextTopic
  length: TextLength
}
