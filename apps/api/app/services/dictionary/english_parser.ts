import type { DictionaryEntry } from '#services/dictionary/dictionary_importer'

const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const

/** Lê um CSV simples, com campos entre aspas quando contêm vírgula. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (char === '"') {
        quoted = false
      } else {
        field += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }

  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''))
}

/** Lista de níveis CEFR (CEFR-J ou Octanove): colunas headword, pos, CEFR. */
export function parseCefrList(csv: string): { headword: string; level: string }[] {
  const [header, ...rows] = parseCsv(csv)
  const headwordAt = header.indexOf('headword')
  const levelAt = header.indexOf('CEFR')

  return rows.map((cells) => ({
    headword: cells[headwordAt].trim(),
    level: cells[levelAt].trim(),
  }))
}

/** ipa-dict: "palavra<TAB>/ipa1/, /ipa2/" por linha. */
export function parseIpaDict(text: string): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const line of text.split(/\r?\n/)) {
    const [word, ipa] = line.split('\t')
    if (!word || !ipa) continue
    map.set(
      word.toLowerCase(),
      ipa
        .split(',')
        .map((reading) => reading.trim())
        .filter(Boolean)
    )
  }
  return map
}

/** wordfreq exportado: [[palavra, log_freq], …] em ordem de frequência. */
export function parseWordfreq(json: [string, number][]): Map<string, number> {
  const map = new Map<string, number>()
  json.forEach(([word], index) => {
    if (!map.has(word)) map.set(word, index + 1)
  })
  return map
}

function lowestLevel(levels: string[]): string {
  return [...levels].sort(
    (a, b) =>
      CEFR_ORDER.indexOf(a as (typeof CEFR_ORDER)[number]) -
      CEFR_ORDER.indexOf(b as (typeof CEFR_ORDER)[number])
  )[0]
}

/**
 * Junta as três fontes em entradas do dicionário. O termo é a primeira
 * grafia do headword (adviser/advisor → adviser); as outras grafias só
 * ajudam a achar IPA e frequência. A mesma palavra em várias classes
 * gramaticais vira uma entrada com o menor nível. Nada é inventado: sem
 * IPA no ipa-dict, a entrada fica sem leitura.
 */
export function buildEnglishEntries(
  cefr: { headword: string; level: string }[],
  ipa: Map<string, string[]>,
  frequency: Map<string, number>
): DictionaryEntry[] {
  const byTerm = new Map<string, { spellings: Set<string>; levels: string[] }>()

  for (const { headword, level } of cefr) {
    if (!CEFR_ORDER.includes(level as (typeof CEFR_ORDER)[number])) continue

    const spellings = headword
      .split('/')
      .map((spelling) => spelling.trim())
      .filter(Boolean)
    if (spellings.length === 0) continue

    const term = spellings[0]
    const current = byTerm.get(term) ?? { spellings: new Set<string>(), levels: [] }
    spellings.forEach((spelling) => current.spellings.add(spelling))
    current.levels.push(level)
    byTerm.set(term, current)
  }

  return [...byTerm.entries()].map(([term, { spellings, levels }]) => {
    const lookups = [...spellings].map((spelling) => spelling.toLowerCase())
    const readings = lookups.map((spelling) => ipa.get(spelling)).find(Boolean) ?? []
    const ranks = lookups
      .map((spelling) => frequency.get(spelling))
      .filter((rank): rank is number => rank !== undefined)

    return {
      term,
      kind: term.includes(' ') ? ('phrase' as const) : ('word' as const),
      level: lowestLevel(levels),
      frequencyRank: ranks.length > 0 ? Math.min(...ranks) : null,
      readings,
      glosses: [],
    }
  })
}
