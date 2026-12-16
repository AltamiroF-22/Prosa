/**
 * Os ajustes do leitor: tamanho da letra, entrelinha, fonte, alinhamento e
 * quantas páginas por vez. Ficam só neste navegador (como o idioma e o
 * tema), e valem para todos os textos.
 */
export type ReaderLineHeight = 'compacta' | 'normal' | 'folgada'
export type ReaderFont = 'sans' | 'serif'
export type ReaderAlign = 'esquerda' | 'justificado'
/** `auto`: duas páginas quando cabem, uma na tela estreita. */
export type ReaderPages = 'auto' | 'uma' | 'duas'

export interface ReaderSettings {
  /** Escala da letra, em %. */
  fontScale: number
  lineHeight: ReaderLineHeight
  font: ReaderFont
  align: ReaderAlign
  pages: ReaderPages
  /**
   * A leitura sobre o texto (pinyin) em todo caractere, mesmo nos sabidos:
   * o "sempre" do "Aa". Ligar e desligar a leitura é o andaime
   * `leitura_no_texto` (ver useReadingOverText).
   */
  readingAlways: boolean
  /**
   * A tradução embaixo de cada frase sempre à mostra, sem tocar: o
   * "sempre" do "Aa". Ligar e desligar a tradução é o andaime
   * `traducao_da_frase` (ver useSentenceTranslation).
   */
  translationAlways: boolean
}

const STORAGE_KEY = 'prosa.leitor.ajustes'

export const READER_FONT_SCALE = { min: 70, max: 160, step: 10 } as const

export const READER_DEFAULTS: Readonly<ReaderSettings> = Object.freeze({
  fontScale: 100,
  lineHeight: 'normal',
  font: 'sans',
  align: 'esquerda',
  pages: 'auto',
  readingAlways: false,
  translationAlways: false,
})

/** Quanto cada entrelinha multiplica a do idioma. */
export const READER_LINE_HEIGHTS: Record<ReaderLineHeight, number> = {
  compacta: 0.88,
  normal: 1,
  folgada: 1.16,
}

const pick = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback

/** Lê o que foi guardado, conferindo cada campo (o que não serve volta ao padrão). */
export function parseReaderSettings(raw: string | null): ReaderSettings {
  let stored: Partial<Record<keyof ReaderSettings, unknown>> = {}
  try {
    stored = raw ? (JSON.parse(raw) as typeof stored) : {}
  } catch {
    stored = {}
  }
  const scale = Number(stored.fontScale)
  const { min, max, step } = READER_FONT_SCALE
  return {
    fontScale: Number.isFinite(scale)
      ? Math.min(max, Math.max(min, Math.round(scale / step) * step))
      : READER_DEFAULTS.fontScale,
    lineHeight: pick(stored.lineHeight, ['compacta', 'normal', 'folgada'], READER_DEFAULTS.lineHeight),
    font: pick(stored.font, ['sans', 'serif'], READER_DEFAULTS.font),
    align: pick(stored.align, ['esquerda', 'justificado'], READER_DEFAULTS.align),
    pages: pick(stored.pages, ['auto', 'uma', 'duas'], READER_DEFAULTS.pages),
    readingAlways: stored.readingAlways === true,
    translationAlways: stored.translationAlways === true,
  }
}

export function useReaderSettings() {
  const settings = useState<ReaderSettings>('reader-settings', () =>
    parseReaderSettings(readStored(STORAGE_KEY))
  )

  watch(settings, (value) => writeStored(STORAGE_KEY, JSON.stringify(value)), { deep: true })

  function bigger() {
    settings.value.fontScale = Math.min(READER_FONT_SCALE.max, settings.value.fontScale + READER_FONT_SCALE.step)
  }

  function smaller() {
    settings.value.fontScale = Math.max(READER_FONT_SCALE.min, settings.value.fontScale - READER_FONT_SCALE.step)
  }

  function reset() {
    settings.value = { ...READER_DEFAULTS }
  }

  return { settings, bigger, smaller, reset }
}
