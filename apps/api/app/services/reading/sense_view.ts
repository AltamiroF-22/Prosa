import type { GlossLang, LanguageCode, SenseView } from '@prosa/shared'
import type Occurrence from '#models/occurrence'
import type Sense from '#models/sense'

/**
 * Textos de um sentido (ou de uma explicação) por idioma em que estão
 * escritos. "No idioma da palavra" aparece direto; em outro idioma é
 * tradução, que só vem pelo reveal.
 */
export function senseTexts(sense: Sense): { lang: GlossLang; text: string }[] {
  const texts: { lang: GlossLang; text: string }[] = []
  // o português primeiro: é o que o brasileiro lê (VUL-45); o inglês fica como "ver em inglês"
  if (sense.glossPt) texts.push({ lang: 'pt', text: sense.glossPt })
  if (sense.glossEn) texts.push({ lang: 'en', text: sense.glossEn })
  return texts
}

export function explanationTexts(occurrence: Occurrence): { lang: GlossLang; text: string }[] {
  const texts: { lang: GlossLang; text: string }[] = []
  if (occurrence.explanationEn) texts.push({ lang: 'en', text: occurrence.explanationEn })
  if (occurrence.explanationPt) texts.push({ lang: 'pt', text: occurrence.explanationPt })
  return texts
}

export const inLanguage = (texts: { lang: string; text: string }[], language: LanguageCode) =>
  texts.find((item) => item.lang === (language as string))?.text ?? null

export const notInLanguage = <T extends { lang: string }>(texts: T[], language: LanguageCode) =>
  texts.filter((item) => item.lang !== (language as string))

export function senseView(sense: Sense, language: LanguageCode): SenseView {
  return {
    id: sense.id,
    partOfSpeech: sense.partOfSpeech,
    gloss: inLanguage(senseTexts(sense), language),
    isOwn: sense.ownerUserId !== null,
  }
}
