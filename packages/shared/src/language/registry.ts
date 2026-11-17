import { LANGUAGE_CODES, type LanguageAdapter, type LanguageCode } from './adapter.js'
import { enAdapter } from './en.js'
import { zhAdapter } from './zh.js'

const adapters: Record<LanguageCode, LanguageAdapter> = {
  en: enAdapter,
  zh: zhAdapter,
}

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && (LANGUAGE_CODES as readonly string[]).includes(value)
}

export function getLanguageAdapter(code: LanguageCode): LanguageAdapter {
  return adapters[code]
}

/** Todos os adapters, na ordem em que aparecem no seletor de idioma. */
export function listLanguageAdapters(): LanguageAdapter[] {
  return LANGUAGE_CODES.map((code) => adapters[code])
}
