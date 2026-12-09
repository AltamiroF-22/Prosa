/**
 * Onde a resposta e a correção diferem, para pintar na tela Revisão: as
 * palavras e a pontuação de cada lado que não estão no outro. Separa com o
 * Intl.Segmenter no locale do idioma (palavras no inglês, palavras do ICU no
 * mandarim), sem regra por idioma. Maiúsculas e ’/' não contam como erro.
 */
export interface DiffPiece {
  text: string
  /** Não está do outro lado: errado (na resposta) ou corrigido (na correção). */
  changed: boolean
}

interface Token {
  text: string
  space: boolean
  /** Não está na maior subsequência comum (só nos que não são espaço). */
  changed: boolean
}

function tokens(text: string, locale: string): Token[] {
  const segmenter = new Intl.Segmenter(locale, { granularity: 'word' })
  return [...segmenter.segment(text)].map(({ segment }) => ({
    text: segment,
    space: segment.trim() === '',
    changed: false,
  }))
}

const key = (token: Token) => token.text.normalize('NFC').toLowerCase().replace(/’/g, "'")

/** Marca `changed` nos tokens (sem os espaços) de cada lado que ficam fora da maior subsequência comum. */
function markChanges(a: Token[], b: Token[]) {
  const keysA = a.map(key)
  const keysB = b.map(key)
  const cols = b.length + 1
  const table = new Uint16Array((a.length + 1) * cols)
  const at = (i: number, j: number) => table[i * cols + j] ?? 0
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * cols + j] =
        keysA[i] === keysB[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  for (const token of [...a, ...b]) token.changed = true
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (keysA[i] === keysB[j]) {
      a[i++]!.changed = false
      b[j++]!.changed = false
    } else if (at(i + 1, j) >= at(i, j + 1)) i++
    else j++
  }
}

/** Junta os tokens em pedaços; o espaço entre dois trechos mudados fica mudado também. */
function pieces(list: Token[]): DiffPiece[] {
  const result: DiffPiece[] = []
  let previous: Token | null = null // o último token que não é espaço
  list.forEach((token, index) => {
    let changed = token.changed
    if (token.space) {
      const next = list.slice(index + 1).find((other) => !other.space)
      changed = Boolean(previous?.changed && next?.changed)
    } else previous = token
    const last = result.at(-1)
    if (last && last.changed === changed) last.text += token.text
    else result.push({ text: token.text, changed })
  })
  return result
}

export function answerDiff(typed: string, corrected: string, locale: string) {
  const a = tokens(typed, locale)
  const b = tokens(corrected, locale)
  markChanges(
    a.filter((token) => !token.space),
    b.filter((token) => !token.space)
  )
  return { typed: pieces(a), corrected: pieces(b) }
}
