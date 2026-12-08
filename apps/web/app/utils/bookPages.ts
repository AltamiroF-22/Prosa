/**
 * As contas do leitor em forma de livro aberto. O texto corre em colunas
 * CSS de altura fixa (uma ou duas por vez, as "páginas"); virar a página
 * desloca as colunas para o lado. Cada coluna mede
 * (largura − vão × (colunas − 1)) / colunas, e a próxima dupla começa uma
 * largura e um vão depois: `largura + vão`.
 *
 * Tudo é medido em px a partir do `offsetLeft` das palavras, que não muda
 * com o deslocamento (transform).
 */
export interface BookGeometry {
  /** A largura visível do livro (as páginas lado a lado). */
  width: number
  /** O vão entre as colunas (a lombada, no meio das duas páginas). */
  gap: number
  /** Páginas por vez: 1 ou 2. */
  perSpread: number
}

/** Quanto anda uma virada de página (uma dupla, ou uma página sozinha). */
export function spreadAdvance({ width, gap }: BookGeometry) {
  return Math.max(1, width + gap)
}

/** Quanto anda de uma coluna (página) para a próxima. */
export function columnAdvance(geometry: BookGeometry) {
  return spreadAdvance(geometry) / Math.max(1, geometry.perSpread)
}

/** A dupla (vista) em que está um elemento que começa em `left`. */
export function spreadOf(left: number, geometry: BookGeometry) {
  // +1: o arredondamento do navegador pode pôr a coluna meio px antes
  return Math.max(0, Math.floor((left + 1) / spreadAdvance(geometry)))
}

/** A página (coluna) em que está um elemento que começa em `left`. */
export function columnOf(left: number, geometry: BookGeometry) {
  return Math.max(0, Math.floor((left + 1) / columnAdvance(geometry)))
}

/**
 * Quantas páginas e quantas viradas o texto tem, pelo começo do último
 * pedaço do texto. Sempre pelo menos uma.
 */
export function bookLayout(lastLeft: number, geometry: BookGeometry) {
  const columns = columnOf(lastLeft, geometry) + 1
  const perSpread = Math.max(1, geometry.perSpread)
  return { columns, spreads: Math.ceil(columns / perSpread) }
}

/**
 * As páginas que uma dupla mostra, contadas a partir de 1 (a última dupla
 * pode ter uma página só).
 */
export function spreadPages(spread: number, columns: number, perSpread: number) {
  const first = spread * perSpread + 1
  return { first, last: Math.min(columns, first + perSpread - 1) }
}

/** A % lida ao chegar na dupla `spread` (a última dupla = 100). */
export function spreadProgress(spread: number, spreads: number) {
  if (spreads <= 1) return 100
  return Math.round(((spread + 1) / spreads) * 100)
}

/** A dupla em que se volta a um texto lido até `progress` %. */
export function spreadForProgress(progress: number, spreads: number) {
  if (progress <= 0 || progress >= 100) return 0
  return Math.min(spreads - 1, Math.max(0, Math.round((progress / 100) * spreads) - 1))
}
