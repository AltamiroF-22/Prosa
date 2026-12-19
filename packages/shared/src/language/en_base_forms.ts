/**
 * As formas de base prováveis de uma palavra inglesa flexionada, para achar
 * o nível dela no dicionário (VUL-49): o CEFR-J lista "cat" e "go", não
 * "cats" e "went". Não é lematização: as regras geram candidatas, e só vale
 * a que o dicionário tiver. Uma candidata errada ("bus" → "bu") não acha
 * nada e não atrapalha.
 */

/** Os irregulares mais comuns (passado, particípio e plurais). */
const IRREGULAR: Record<string, string> = {
  went: 'go', gone: 'go', did: 'do', done: 'do', does: 'do', had: 'have', has: 'have',
  made: 'make', said: 'say', got: 'get', gotten: 'get', took: 'take', taken: 'take',
  came: 'come', knew: 'know', known: 'know', thought: 'think', told: 'tell', gave: 'give',
  given: 'give', found: 'find', left: 'leave', felt: 'feel', saw: 'see', seen: 'see',
  ran: 'run', ate: 'eat', eaten: 'eat', wrote: 'write', written: 'write', bought: 'buy',
  brought: 'bring', began: 'begin', begun: 'begin', kept: 'keep', held: 'hold',
  stood: 'stand', heard: 'hear', meant: 'mean', met: 'meet', paid: 'pay', sat: 'sit',
  spoke: 'speak', spoken: 'speak', spent: 'spend', grew: 'grow', grown: 'grow', lost: 'lose',
  fell: 'fall', fallen: 'fall', sent: 'send', built: 'build', understood: 'understand',
  drew: 'draw', drawn: 'draw', broke: 'break', broken: 'break', chose: 'choose',
  chosen: 'choose', drove: 'drive', driven: 'drive', flew: 'fly', flown: 'fly', forgot: 'forget',
  forgotten: 'forget', slept: 'sleep', sold: 'sell', taught: 'teach', caught: 'catch',
  fought: 'fight', won: 'win', wore: 'wear', worn: 'wear', woke: 'wake', swam: 'swim',
  sang: 'sing', sung: 'sing', drank: 'drink', drunk: 'drink', rode: 'ride', ridden: 'ride',
  became: 'become', led: 'lead', read: 'read', children: 'child', men: 'man', women: 'woman',
  people: 'person', feet: 'foot', teeth: 'tooth', mice: 'mouse', better: 'good', best: 'good',
  worse: 'bad', worst: 'bad',
}

const VOWEL = /[aeiou]/
const DOUBLED = /([b-df-hj-np-tv-z])\1$/

/** Tira o sufixo e devolve as bases possíveis do que sobrou. */
function stems(stem: string, options: { e?: boolean; y?: boolean } = {}) {
  if (stem.length < 2 || !VOWEL.test(stem.replace(/y$/, ''))) return []
  const out = [stem]
  if (options.e) out.push(`${stem}e`)
  if (DOUBLED.test(stem)) out.push(stem.slice(0, -1))
  return out
}

export function englishBaseForms(word: string): string[] {
  const w = word.toLowerCase()
  const out: string[] = []
  const add = (forms: string[]) => {
    for (const form of forms) if (form !== w && !out.includes(form)) out.push(form)
  }

  if (IRREGULAR[w]) add([IRREGULAR[w]])
  if (w.endsWith("'s")) add([w.slice(0, -2)])

  if (w.endsWith('ies') || w.endsWith('ied')) add([`${w.slice(0, -3)}y`])
  if (w.endsWith('es')) add([w.slice(0, -2)])
  if (w.endsWith('s') && !w.endsWith('ss')) add([w.slice(0, -1)])
  if (w.endsWith('ed')) add([...stems(w.slice(0, -2), { e: true }), w.slice(0, -1)])
  if (w.endsWith('ing')) add(stems(w.slice(0, -3), { e: true }))
  if (w.endsWith('iest')) add([`${w.slice(0, -4)}y`])
  if (w.endsWith('ier')) add([`${w.slice(0, -3)}y`])
  if (w.endsWith('est')) add(stems(w.slice(0, -3), { e: true }))
  if (w.endsWith('er')) add(stems(w.slice(0, -2), { e: true }))
  if (w.endsWith('ily')) add([`${w.slice(0, -3)}y`])
  if (w.endsWith('ly')) add([w.slice(0, -2)])

  return out
}
