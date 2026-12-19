import { FIRM_STABILITY_DAYS, type ReviewCardKind } from '@prosa/shared'
import { FSRS_STATE_NEW, FSRS_STATE_REVIEW } from '#services/review/review_engine'

/**
 * Os cards da mesma frase (da mesma nota) são IRMÃOS. Código puro: entram
 * os cards de cada frase e o dia de estudo, sai quem vai para a fila.
 *
 * - **Irmãos não vêm juntos.** Num dia, aparece um card de cada frase; os
 *   outros ficam para outro dia (o "enterrar irmãos" do Anki). A exceção é
 *   o card que já foi respondido hoje e voltou (o "nao_lembrei"): ele volta
 *   na mesma sessão.
 * - **Primeiro contato** (VUL-52). Enquanto a frase tem o card de
 *   apresentar novo (a fila só o passa com o andaime ligado e a frase sem
 *   começar), só ele sai: ver, ouvir e copiar vêm antes de qualquer
 *   pedido. Como ele é respondido no dia, o traduzir fica para o seguinte.
 * - **Liberar aos poucos.** A frase começa com o traduzir e a primeira
 *   mudança. Cada mudança seguinte se libera quando todas as de antes (e o
 *   traduzir) estão firmes. O criar vem por último, com todas firmes. Card
 *   que já saiu de novo nunca volta a ficar preso.
 */

/** O que as regras precisam de um card da frase. */
export interface SiblingCard {
  id: number
  noteId: number
  kind: ReviewCardKind
  position: number
  state: number
  stability: number
  lastReview: Date | null
}

/** Os cards de uma frase, todos (inclusive os que não estão na fila de hoje). */
export interface SiblingNote {
  /** A IA ainda vai escrever o traduzir e as mudanças. */
  generating: boolean
  cards: SiblingCard[]
}

export interface StudyDay {
  start: Date
  end: Date
}

/** Quantos cards da escada (traduzir e mudanças) a frase tem desde o começo. */
export const UNLOCKED_FROM_START = 2

/** Firme: em revisão, com estabilidade de pelo menos FIRM_STABILITY_DAYS dias. */
export function isFirm(card: Pick<SiblingCard, 'state' | 'stability'>) {
  return card.state === FSRS_STATE_REVIEW && card.stability >= FIRM_STABILITY_DAYS
}

/** Os ids dos cards da frase que já podem ir para a fila. */
export function unlockedCards(note: SiblingNote): Set<number> {
  const byPosition = [...note.cards].sort((a, b) => a.position - b.position || a.id - b.id)
  const present = byPosition.find(
    (card) => card.kind === 'apresentar' && card.state === FSRS_STATE_NEW
  )
  if (present) return new Set([present.id])
  // a escada: o traduzir e depois as mudanças, na ordem da nota
  const ladder = [
    ...byPosition.filter((card) => card.kind === 'traduzir'),
    ...byPosition.filter((card) => card.kind === 'mudanca'),
  ]
  const unlocked = new Set<number>()

  let allFirm = true
  for (const [index, card] of ladder.entries()) {
    if (index < UNLOCKED_FROM_START || allFirm) unlocked.add(card.id)
    allFirm &&= isFirm(card)
  }

  // o criar: por último; sozinho na frase, só quando a IA não vai escrever mais nada
  const createReady = ladder.length > 0 ? allFirm : !note.generating
  for (const card of byPosition) {
    if (card.kind === 'criar' && createReady) unlocked.add(card.id)
    if (card.state !== FSRS_STATE_NEW) unlocked.add(card.id)
  }
  return unlocked
}

function answeredOn(card: SiblingCard, day: StudyDay) {
  return card.lastReview !== null && card.lastReview >= day.start && card.lastReview < day.end
}

/**
 * Tira da fila (já na ordem) os cards presos e os irmãos: fica no máximo um
 * card de cada frase, fora o que já foi respondido hoje e voltou. Uma frase
 * que teve card respondido hoje não mostra outro irmão no mesmo dia.
 */
export function siblingQueue<T extends { card: SiblingCard }>(
  items: T[],
  notes: Map<number, SiblingNote>,
  day: StudyDay
): T[] {
  const unlocked = new Map<number, Set<number>>()
  const touched = new Set<number>()
  for (const [noteId, note] of notes) {
    unlocked.set(noteId, unlockedCards(note))
    if (note.cards.some((card) => answeredOn(card, day))) touched.add(noteId)
  }

  const shown = new Set<number>()
  return items.filter(({ card }) => {
    // o que voltou por erro (respondido hoje e de novo na fila) sempre volta
    if (answeredOn(card, day)) return true
    if (!unlocked.get(card.noteId)?.has(card.id)) return false
    if (touched.has(card.noteId) || shown.has(card.noteId)) return false
    shown.add(card.noteId)
    return true
  })
}
