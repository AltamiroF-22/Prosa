import { describe, expect, it } from 'vitest'
import { encodeWav } from '~/utils/wav'

/**
 * A gravação vai à nota de pronúncia em WAV PCM 16 bits mono (VUL-40): o
 * servidor lê o cabeçalho e recusa o que não for isso.
 */
describe('encodeWav', () => {
  it('monta o cabeçalho PCM mono 16 bits e as amostras, cortando fora de -1 a 1', async () => {
    const blob = encodeWav(Float32Array.from([0, 1, -1, 2, -0.5]), 16_000)
    const view = new DataView(await blob.arrayBuffer())
    const tag = (at: number) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4))

    expect(blob.type).toBe('audio/wav')
    expect(view.byteLength).toBe(44 + 5 * 2)
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
    expect(view.getUint16(20, true)).toBe(1) // PCM
    expect(view.getUint16(22, true)).toBe(1) // mono
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(view.getUint32(40, true)).toBe(10)
    const samples = [0, 1, 2, 3, 4].map((at) => view.getInt16(44 + at * 2, true))
    expect(samples).toEqual([0, 32767, -32768, 32767, -16384])
  })
})
