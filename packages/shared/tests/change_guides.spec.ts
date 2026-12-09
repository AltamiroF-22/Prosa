import { describe, expect, it } from 'vitest'
import { LANGUAGE_CODES, getLanguageAdapter } from '../src/index.js'

describe('changeGuides', () => {
  it.each(LANGUAGE_CODES)('toda mudança de %s tem o "?" explicado', (code) => {
    const adapter = getLanguageAdapter(code)
    for (const change of adapter.sentenceChanges) {
      const guide = adapter.changeGuides[change]
      expect(guide, change).toBeDefined()
      expect(guide!.what.length, change).toBeGreaterThan(10)
      expect(guide!.how.length, change).toBeGreaterThan(10)
      expect(guide!.example.from, change).not.toBe(guide!.example.to)
    }
  })
})
