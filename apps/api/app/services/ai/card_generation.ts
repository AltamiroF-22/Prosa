import vine, { errors } from '@vinejs/vine'
import type { Infer } from '@vinejs/vine/types'
import {
  SENTENCE_CHANGES,
  looseAnswer,
  type LanguageCode,
  type SentenceChange,
} from '@prosa/shared'
import { findTerm } from '#services/study/find_term'
import { containsWord, givesAway } from '#services/study/review_hints'
import { CHANGES_WITH_DETAIL } from '#services/study/sentence_changes'

/**
 * A parte pura da criação dos cards da frase: o pedido à IA, o esquema da
 * resposta, a validação e as conferências do servidor.
 *
 * A IA lê a frase (a nota), traduz para o português e, para cada mudança
 * que cabe nela, escreve a referência. Ela só escreve frases: quais cards
 * existem é a lista do idioma, e a data de cada um é do FSRS.
 */

/** Uma nota do lote, como vai para a IA. */
export interface NoteInput {
  itemId: string
  /** A palavra (ou o trecho) como aparece na frase. */
  term: string
  /** O sentido da palavra na frase (definição em inglês e/ou português). */
  senseEn: string | null
  sensePt: string | null
  sentence: string
  /** As mudanças que o idioma conhece; a IA escolhe as que cabem. */
  changes: readonly SentenceChange[]
}

/** O nome do idioma nos pedidos à IA (em inglês). */
export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  zh: 'Mandarin Chinese (simplified characters)',
}

/** O que cada mudança quer dizer, para a IA. */
const CHANGE_MEANINGS: Record<SentenceChange, string> = {
  negativa: 'make the sentence negative',
  afirmativa: 'make a negative sentence affirmative (only when the sentence is negative)',
  pergunta: 'turn it into a question',
  passado: 'put it in the past (simple past, or the natural past form)',
  futuro: 'put it in the future (will or going to)',
  present_perfect: 'put it in the present perfect',
  plural: 'make the subject or the object plural',
  outro_sujeito: 'change who does the action (I -> she, we -> they)',
  infinitivo: 'use the verb in a to + verb construction ("I want to ...")',
  gerundio: 'use the verb in an -ing construction ("I enjoy ...ing")',
  passiva: 'put it in the passive voice',
  discurso_indireto: 'put it in reported speech',
  condicional: 'put it in the conditional, with would',
}

export function systemPrompt(language: LanguageCode) {
  const name = LANGUAGE_NAMES[language]
  return `You prepare review cards for a Brazilian learner of ${name}. Each item is a sentence the learner read, with a term (a word or phrase) used in one specific sense. The learner will translate the sentence back from Portuguese, and rewrite it with one change at a time.

For every item in the input, return exactly one entry:
- item_id: the item's id.
- translation_pt: a natural Brazilian Portuguese translation of the whole sentence.
- translation_hint: a grammar clue for translating translation_pt back into the original sentence, without naming the term (see "Hints" below).
- changes: one entry for each change in the item's "changes" list that fits this sentence naturally. Leave out a change that does not apply or would sound odd (for example "afirmativa" for a sentence that is already affirmative, "passiva" for a verb with no object, "futuro" when the future sounds unnatural). Each entry:
  - change: the change id.
  - reference: the sentence rewritten with ONLY that change. Keep everything else, and keep the term in the same sense. The term may be inflected (like -> liked, go -> went, have -> has).
  - term_in_reference: the term exactly as it appears in reference ("went", "liked").
  - detail: for "outro_sujeito", the new subject you used ("she"); for "discurso_indireto", the words that open the reported speech ("He said"); null for every other change.
  - hint: a grammar clue for this change (see "Hints" below).

What each change means:
${SENTENCE_CHANGES.map((change) => `- ${change}: ${CHANGE_MEANINGS[change]}`).join('\n')}

Hints: the learner asks for a hint when stuck, before seeing the answer. Write one short grammar clue in Brazilian Portuguese (at most 120 characters) that jogs the memory without giving the answer away: "o passado de go é irregular", "a pergunta no presente pede do", "like vem direto antes do objeto, sem preposição". You may name the term in its base form, but never write the answer, nor the term as it appears in reference when it is inflected ("went"). Use an empty string when there is no useful clue.`
}

export function userPrompt(language: LanguageCode, notes: NoteInput[]) {
  return JSON.stringify({
    language,
    items: notes.map((note) => ({
      item_id: note.itemId,
      term: note.term,
      sense_en: note.senseEn,
      sense_pt: note.sensePt,
      sentence: note.sentence,
      changes: note.changes,
    })),
  })
}

/** JSON Schema da resposta (saída estruturada). */
export const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['item_id', 'translation_pt', 'translation_hint', 'changes'],
        properties: {
          item_id: { type: 'string' },
          translation_pt: { type: 'string' },
          translation_hint: { type: 'string' },
          changes: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['change', 'reference', 'term_in_reference', 'detail', 'hint'],
              properties: {
                change: { type: 'string', enum: [...SENTENCE_CHANGES] },
                reference: { type: 'string' },
                term_in_reference: { type: 'string' },
                detail: { type: ['string', 'null'] },
                hint: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
} as const

const responseValidator = vine.create({
  items: vine.array(
    vine.object({
      item_id: vine.string(),
      translation_pt: vine.string().trim().maxLength(400),
      // a pista é opcional: uma ruim sai sozinha, sem derrubar a nota (ver checkHint)
      translation_hint: vine.string().trim().nullable().optional(),
      changes: vine.array(
        vine.object({
          change: vine.enum(SENTENCE_CHANGES),
          reference: vine.string().trim().maxLength(400),
          term_in_reference: vine.string().trim().maxLength(100),
          detail: vine.string().trim().maxLength(60).nullable(),
          hint: vine.string().trim().nullable().optional(),
        })
      ),
    })
  ),
})

export type NoteResult = Infer<typeof responseValidator>['items'][number]

export async function parseResponse(json: unknown): Promise<NoteResult[] | null> {
  try {
    const { items } = await responseValidator.validate(json)
    return items
  } catch (error) {
    if (error instanceof errors.E_VALIDATION_ERROR) return null
    throw error
  }
}

export interface CheckedChange {
  change: SentenceChange
  reference: string
  termInReference: string
  detail: string | null
  /** A pista de gramática (VUL-36); null quando não veio ou não serve. */
  hint: string | null
}

export interface CheckedNote {
  translationPt: string
  /** A pista de gramática do traduzir; null quando não veio ou não serve. */
  translationHint: string | null
  changes: CheckedChange[]
  /** As mudanças recusadas, com o motivo (para o log). */
  rejected: { change: string; reason: string }[]
}

/** A pergunta termina em ponto de interrogação (aspas e parênteses depois valem). */
const QUESTION = /[?？][\s"'”’»)]*$/u

/**
 * As conferências do servidor. A nota passa quando a tradução serve; cada
 * mudança passa sozinha:
 * - é uma das mudanças pedidas, e só uma vez;
 * - a referência muda a frase e tem a palavra, na forma que a IA disse
 *   (flexionada: went, liked, has);
 * - a pergunta termina em "?";
 * - o novo sujeito e o começo do discurso indireto vêm no detalhe.
 * Devolve a nota conferida ou o motivo da recusa.
 */
export function checkNote(
  result: NoteResult,
  input: NoteInput
): { ok: true; note: CheckedNote } | { ok: false; reason: string } {
  const translationPt = result.translation_pt
  if (!translationPt) return { ok: false, reason: 'sem tradução' }
  if (looseAnswer(translationPt) === looseAnswer(input.sentence)) {
    return { ok: false, reason: 'tradução igual à frase' }
  }

  const changes: CheckedChange[] = []
  const rejected: CheckedNote['rejected'] = []
  const counts = new Map<string, number>()
  for (const item of result.changes) counts.set(item.change, (counts.get(item.change) ?? 0) + 1)

  for (const item of result.changes) {
    const reason = rejectChange(item, input, counts.get(item.change) ?? 0)
    if (reason) {
      rejected.push({ change: item.change, reason })
      continue
    }
    changes.push({
      change: item.change,
      reference: item.reference,
      termInReference: item.term_in_reference,
      detail: CHANGES_WITH_DETAIL.includes(item.change) ? item.detail : null,
      hint: checkHint(
        item.hint,
        item.reference,
        looseAnswer(item.term_in_reference) === looseAnswer(input.term)
          ? null
          : item.term_in_reference
      ),
    })
  }
  const translationHint = checkHint(result.translation_hint, input.sentence, input.term)
  return { ok: true, note: { translationPt, translationHint, changes, rejected } }
}

function rejectChange(
  item: NoteResult['changes'][number],
  input: NoteInput,
  count: number
): string | null {
  if (!input.changes.includes(item.change)) return 'mudança que não foi pedida'
  if (count > 1) return 'mudança repetida'
  if (!item.reference) return 'sem referência'
  if (looseAnswer(item.reference) === looseAnswer(input.sentence)) return 'referência igual à frase'
  if (!item.term_in_reference || !findTerm(item.reference, item.term_in_reference)) {
    return 'referência sem a palavra'
  }
  if (item.change === 'pergunta' && !QUESTION.test(item.reference)) return 'pergunta sem "?"'
  if (CHANGES_WITH_DETAIL.includes(item.change) && !item.detail) return 'sem o detalhe'
  return null
}

/** A pista de gramática passa do tamanho de uma dica. */
export const MAX_HINT_CHARS = 200

/**
 * A pista de gramática (VUL-36) só vale se é uma dica: curta, sem a
 * resposta inteira e sem a palavra escondida: no traduzir, a palavra do
 * card (ela é a terceira dica); na mudança, a forma da palavra quando ela
 * muda ("went" entrega o passado de "go"). Uma pista ruim sai sozinha; o card
 * fica com as outras dicas.
 */
export function checkHint(
  hint: string | null | undefined,
  reference: string,
  hidden: string | null
): string | null {
  const text = hint?.trim()
  if (!text || text.length > MAX_HINT_CHARS) return null
  if (givesAway(text, reference)) return null
  if (hidden && containsWord(text, hidden)) return null
  return text
}
