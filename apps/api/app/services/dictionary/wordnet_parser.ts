import { strFromU8, unzipSync } from 'fflate'

/**
 * Open English WordNet, formato JSON (english-wordnet-YYYY-json.zip):
 * - entries-*.json: lema → { classe gramatical → { sense: [{ synset }] } },
 *   com os sentidos já em ordem de frequência;
 * - noun.*.json, verb.*.json, adj.*.json, adv.*.json: synset → { definition }.
 */
export interface WordnetEntry {
  [partOfSpeech: string]: { sense?: { synset: string }[] }
}

export interface WordnetSynset {
  definition?: string[]
}

export interface Wordnet {
  entries: Map<string, WordnetEntry>
  synsets: Map<string, WordnetSynset>
}

export function readWordnetZip(zip: Uint8Array): Wordnet {
  const files = unzipSync(zip)
  const entries = new Map<string, WordnetEntry>()
  const synsets = new Map<string, WordnetSynset>()

  for (const [name, content] of Object.entries(files)) {
    if (!name.endsWith('.json') || name === 'frames.json') continue
    const json = JSON.parse(strFromU8(content)) as Record<string, unknown>
    const target = name.startsWith('entries-') ? entries : synsets
    for (const [key, value] of Object.entries(json)) {
      target.set(key, value as never)
    }
  }

  return { entries, synsets }
}

/**
 * Até `max` definições de um termo, na ordem do WordNet: o sentido mais
 * comum de cada classe gramatical primeiro (trust: o substantivo e o
 * verbo), depois o segundo de cada uma, e assim por diante. O texto da
 * definição vai como está no arquivo.
 */
export function definitionsFor(wordnet: Wordnet, term: string, max = 3): string[] {
  const entry = wordnet.entries.get(term) ?? wordnet.entries.get(term.toLowerCase())
  if (!entry) return []

  const byPartOfSpeech = Object.values(entry).map((pos) => pos.sense ?? [])
  const definitions: string[] = []
  const longest = Math.max(0, ...byPartOfSpeech.map((senses) => senses.length))

  for (let i = 0; i < longest && definitions.length < max; i++) {
    for (const senses of byPartOfSpeech) {
      const synset = senses[i] && wordnet.synsets.get(senses[i].synset)
      const definition = synset?.definition?.[0]?.trim()
      if (definition && !definitions.includes(definition)) definitions.push(definition)
      if (definitions.length >= max) break
    }
  }

  return definitions
}

/**
 * Todos os sentidos de um termo no WordNet, um por sentido do arquivo, na
 * mesma ordem de definitionsFor: o mais comum de cada classe gramatical
 * primeiro. `sourceRef` é a chave do sentido no WordNet (like%2:37:05::).
 */
export function sensesFor(
  wordnet: Wordnet,
  term: string
): { partOfSpeech: string; glossEn: string; sourceRef: string }[] {
  const entry = wordnet.entries.get(term) ?? wordnet.entries.get(term.toLowerCase())
  if (!entry) return []

  const byPartOfSpeech = Object.entries(entry).map(([partOfSpeech, pos]) => ({
    partOfSpeech,
    senses: (pos.sense ?? []) as { synset: string; id?: string }[],
  }))
  const longest = Math.max(0, ...byPartOfSpeech.map((pos) => pos.senses.length))
  const out: { partOfSpeech: string; glossEn: string; sourceRef: string }[] = []
  const seen = new Set<string>()

  for (let i = 0; i < longest; i++) {
    for (const { partOfSpeech, senses } of byPartOfSpeech) {
      const sense = senses[i]
      const glossEn = sense && wordnet.synsets.get(sense.synset)?.definition?.[0]?.trim()
      const sourceRef = sense?.id ?? sense?.synset
      if (!glossEn || !sourceRef || seen.has(sourceRef)) continue
      seen.add(sourceRef)
      out.push({ partOfSpeech, glossEn, sourceRef })
    }
  }

  return out
}
