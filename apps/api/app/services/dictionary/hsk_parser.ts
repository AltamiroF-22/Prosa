import type { DictionaryEntry } from '#services/dictionary/dictionary_importer'

/**
 * Formato do complete.json de drkameleon/complete-hsk-vocabulary.
 * Só os campos que o Prosa usa.
 */
interface HskForm {
  traditional: string
  transcriptions: { pinyin: string }
  meanings: string[]
}

interface HskEntry {
  simplified: string
  /** Ex.: ["new-1", "old-1"]. "new" é o HSK 3.0, "old" o HSK 2.0. */
  level: string[]
  frequency?: number
  forms: HskForm[]
}

/** Significados que só apontam para outra grafia, como "unofficial variant of 瞭". */
const VARIANT = /^([a-z]+ )?variant of /i

function isVariantOnly(form: HskForm) {
  return form.meanings.length > 0 && form.meanings.every((meaning) => VARIANT.test(meaning))
}

/** Pinyin com maiúscula é nome próprio (sobrenome, lugar): 白 Bái. */
function isProperNoun(form: HskForm) {
  const first = form.transcriptions.pinyin.charAt(0)
  return first !== first.toLowerCase()
}

/** Menor nível do HSK 3.0 da entrada, ou null se ela não está no HSK 3.0. */
function hsk3Level(entry: HskEntry): number | null {
  const levels = entry.level
    .map((level) => /^new-(\d)$/.exec(level)?.[1])
    .filter((level): level is string => level !== undefined)
    .map(Number)

  return levels.length > 0 ? Math.min(...levels) : null
}

/**
 * Escolhe as formas que viram leitura e significado. Descarta variantes de
 * grafia e nomes próprios; se não sobrar nada, recua para não perder a
 * palavra (纪录 só tem formas "variant of").
 */
function usableForms(entry: HskEntry): HskForm[] {
  const common = entry.forms.filter((form) => !isVariantOnly(form) && !isProperNoun(form))
  if (common.length > 0) return common

  const notVariant = entry.forms.filter((form) => !isVariantOnly(form))
  return notVariant.length > 0 ? notVariant : entry.forms
}

/**
 * Converte a lista do HSK em entradas do dicionário, só com as palavras
 * do HSK 3.0 até `maxLevel`. Pinyin, nível e frequência vêm do arquivo,
 * sem nada gerado; os significados em inglês são do CC-CEDICT.
 */
export function parseHsk(entries: HskEntry[], maxLevel: number): DictionaryEntry[] {
  return entries.flatMap((entry) => {
    const level = hsk3Level(entry)
    if (level === null || level > maxLevel) return []

    const forms = usableForms(entry)
    const definitions = [...new Set(forms.flatMap((form) => form.meanings))]

    return [
      {
        term: entry.simplified,
        kind: 'word' as const,
        // o nível 7 do arquivo é o bloco 7–9 do HSK 3.0
        level: level === 7 ? 'HSK7-9' : `HSK${level}`,
        frequencyRank: entry.frequency ?? null,
        readings: [...new Set(forms.map((form) => form.transcriptions.pinyin))],
        glosses: definitions.map((definition) => ({ lang: 'en' as const, definition })),
      },
    ]
  })
}
