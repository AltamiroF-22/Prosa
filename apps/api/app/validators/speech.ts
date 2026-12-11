import vine from '@vinejs/vine'
import { LANGUAGE_CODES, MAX_SPEECH_BYTES, MAX_SPEECH_MS } from '@prosa/shared'

/**
 * Os formatos que o MediaRecorder grava: webm/opus (Chrome, Firefox), mp4
 * (Safari), ogg. Todos vão direto ao provedor, sem converter. A extensão
 * vem dos primeiros bytes do arquivo (o Adonis confere), não do nome; o
 * tipo mandado ao provedor sai dela (o detector chama o webm de vídeo).
 */
export const SPEECH_TYPES: Record<string, string> = {
  webm: 'audio/webm',
  weba: 'audio/webm',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  mp4: 'audio/mp4',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
}
export const SPEECH_EXTNAMES = Object.keys(SPEECH_TYPES)

/** POST /speech/transcriptions (multipart) */
export const transcriptionValidator = vine.create({
  language: vine.enum(LANGUAGE_CODES),
  /** Medido no navegador; um pouco de folga sobre o máximo, que o front já corta. */
  durationMs: vine
    .number()
    .withoutDecimals()
    .min(1)
    .max(MAX_SPEECH_MS + 5_000),
  audio: vine.file({ size: MAX_SPEECH_BYTES, extnames: SPEECH_EXTNAMES }),
})
