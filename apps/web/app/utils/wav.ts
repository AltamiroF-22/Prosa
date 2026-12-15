/** A taxa que a nota de pronúncia pede (o Azure aceita WAV PCM mono a 16 kHz). */
export const PRONUNCIATION_SAMPLE_RATE = 16_000

/**
 * A gravação do microfone (webm/opus, mp4…) em WAV PCM 16 bits, mono, a
 * 16 kHz: o formato que a nota de pronúncia (VUL-40) aceita. O navegador
 * decodifica e reamostra (Web Audio); nada vai a outro lugar. 30 s ficam
 * em ~1 MB.
 */
export async function toWav16k(recording: Blob): Promise<Blob> {
  const decoder = new AudioContext()
  let decoded: AudioBuffer
  try {
    decoded = await decoder.decodeAudioData(await recording.arrayBuffer())
  } finally {
    void decoder.close()
  }
  const rate = PRONUNCIATION_SAMPLE_RATE
  const length = Math.max(1, Math.ceil(decoded.duration * rate))
  // reamostrar e juntar os canais num só: o OfflineAudioContext mono faz os dois
  const offline = new OfflineAudioContext(1, length, rate)
  const source = offline.createBufferSource()
  source.buffer = decoded
  source.connect(offline.destination)
  source.start()
  const mono = await offline.startRendering()
  return encodeWav(mono.getChannelData(0), rate)
}

/** Amostras de -1 a 1 → WAV PCM 16 bits mono. */
export function encodeWav(samples: Float32Array, rate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]!))
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }
  return new Blob([buffer], { type: 'audio/wav' })
}
