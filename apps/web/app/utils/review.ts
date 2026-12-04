import type { LexemeKind, ReviewAnswer } from '@prosa/shared'

/** Os botões da revisão, na ordem das teclas 1, 2 e 3. */
export const REVIEW_BUTTONS: { answer: ReviewAnswer; label: string; key: string }[] = [
  { answer: 'limpo', label: 'Saiu limpo', key: '1' },
  { answer: 'travei', label: 'Travei', key: '2' },
  { answer: 'nao_lembrei', label: 'Não lembrei', key: '3' },
]

const KIND_LABELS: Record<LexemeKind, string> = {
  word: 'palavra',
  phrase: 'trecho',
  chunk: 'trecho',
  char: 'caractere',
}

export const lexemeKindLabel = (kind: LexemeKind) => KIND_LABELS[kind]

const HOUR = 60
const DAY = 24 * HOUR
const MONTH = 30 * DAY

/** Intervalo curto, para a régua: 10 min, 5 h, 4 d, 2 m. */
export function shortInterval(minutes: number) {
  if (minutes < HOUR) return `${minutes} min`
  if (minutes < DAY) return `${Math.round(minutes / HOUR)} h`
  if (minutes < MONTH) return `${Math.round(minutes / DAY)} d`
  return `${Math.round(minutes / MONTH)} m`
}

/** Quando o card volta, por extenso: "Volta em 10 minutos", "Volta amanhã". */
export function waitMessage(minutes: number) {
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
  if (minutes < HOUR) return `Volta em ${plural(minutes, 'minuto', 'minutos')}`
  if (minutes < DAY) return `Volta em ${plural(Math.round(minutes / HOUR), 'hora', 'horas')}`
  const days = Math.round(minutes / DAY)
  if (days === 1) return 'Volta amanhã'
  if (minutes < MONTH) return `Volta em ${days} dias`
  return `Volta em ${plural(Math.round(minutes / MONTH), 'mês', 'meses')}`
}

/** A frase cortada em volta da palavra (start = -1: a palavra não foi achada nela). */
export function splitSentence(sentence: { text: string; start: number; end: number }) {
  if (sentence.start < 0) return { before: sentence.text, term: '', after: '' }
  return {
    before: sentence.text.slice(0, sentence.start),
    term: sentence.text.slice(sentence.start, sentence.end),
    after: sentence.text.slice(sentence.end),
  }
}
