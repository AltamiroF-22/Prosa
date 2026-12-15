import { inject } from '@adonisjs/core'
import { Exception } from '@adonisjs/core/exceptions'
import logger from '@adonisjs/core/services/logger'
import { DateTime } from 'luxon'
import {
  MAX_SPEECH_MS,
  getLanguageAdapter,
  locateWords,
  pronunciationLevel,
  soundToMention,
  type AudioErrorCode,
  type AudioUnavailable,
  type LanguageCode,
  type PronunciationView,
} from '@prosa/shared'
import pronunciationConfig from '#config/pronunciation'
import type { Owner } from '#models/mixins/owned_by_user'
import PronunciationAssessment from '#models/pronunciation_assessment'
import PronunciationUnavailableException from '#exceptions/pronunciation_unavailable_exception'
import Clock from '#services/clock'
import type { Assessment, PronunciationProvider } from '#services/speech/pronunciation_provider'
import PronunciationProviders from '#services/speech/pronunciation_providers'
import { SttError } from '#services/speech/stt_provider'

export interface PronunciationRecording {
  /** A gravação em WAV (PCM 16 bits, mono, 16 kHz), convertida no navegador. */
  audio: Uint8Array<ArrayBuffer>
  language: LanguageCode
  /** O que a pessoa disse (o que o app entendeu): é contra isso que a nota sai. */
  text: string
  /** Quanto durou a gravação, medido no navegador (é o que se limita). */
  durationMs: number
}

type Attempt = AudioUnavailable['attempts'][number]

/** O Azure (REST de áudio curto) só aceita WAV PCM mono a 16 kHz (ou 8 kHz). */
const SAMPLE_RATES = [16_000, 8_000]

/**
 * A nota de pronúncia, palavra por palavra (VUL-40). Fora do core: é só
 * retorno para a pessoa e nunca muda a data do card nem grava tentativa.
 *
 * Provedor por provedor (PronunciationProviders), com a chave do app, que
 * respeita o limite do dia por usuário e o teto do mês. Ainda não há chave
 * do usuário para a pronúncia (o Azure pede chave e região). A gravação
 * passa direto ao provedor e não é guardada; nem a nota: fica só o registro
 * (quem, quanto tempo, com a chave de quem).
 */
@inject()
export default class PronunciationService {
  constructor(
    private clock: Clock,
    private providers: PronunciationProviders
  ) {}

  async assess(user: Owner, recording: PronunciationRecording): Promise<PronunciationView> {
    const sampleRate = wavSampleRate(recording.audio)
    if (sampleRate === null) {
      throw new Exception('A gravação precisa vir em WAV PCM mono, a 16 kHz.', {
        status: 422,
        code: 'E_PRONUNCIATION_FORMAT',
      })
    }
    const durationMs = Math.min(Math.max(Math.round(recording.durationMs), 1), MAX_SPEECH_MS)
    const adapter = getLanguageAdapter(recording.language)
    const attempts: Attempt[] = []

    for (const provider of this.providers.list) {
      if (!provider.appKey) {
        attempts.push({ provider: provider.name, code: 'nao_configurado' })
        continue
      }
      const blocked = await this.appKeyBlocked(user, durationMs)
      if (blocked) {
        attempts.push({ provider: provider.name, code: blocked })
        continue
      }

      try {
        const assessment = await provider.assess({
          audio: recording.audio,
          sampleRate,
          text: recording.text,
          locale: adapter.locale,
          apiKey: provider.appKey,
        })
        await this.record(user, provider, recording.language, durationMs)
        return viewOf(recording, assessment, provider.name)
      } catch (error) {
        if (!(error instanceof SttError)) {
          logger.error(
            { err: error, provider: provider.name },
            'falha inesperada na nota de pronúncia'
          )
        }
        attempts.push({
          provider: provider.name,
          code: error instanceof SttError ? error.code : 'provedor_fora',
        })
      }
    }

    throw new PronunciationUnavailableException(attempts[0]?.code ?? 'nao_configurado', attempts)
  }

  /** Se dá para dar a nota agora: sem isto, o front nem manda a gravação. */
  async available(user: Owner) {
    if (!this.providers.list.some((provider) => provider.appKey)) return false
    return (await this.appKeyBlocked(user, 1)) === null
  }

  /** O motivo para não usar a chave do app agora, ou null. */
  private async appKeyBlocked(user: Owner, durationMs: number): Promise<AudioErrorCode | null> {
    const day = this.clock.studyDay()
    const today = await sumMs(
      PronunciationAssessment.ownedBy(user)
        .where('key_owner', 'app')
        .where('created_at', '>=', day.start)
        .where('created_at', '<', day.end)
    )
    if (today + durationMs > pronunciationConfig.userDailySeconds * 1000) return 'limite_usuario'

    const month = this.clock.studyMonth()
    const thisMonth = await sumMs(
      // soma de todos os usuários: o teto é do app
      PronunciationAssessment.query()
        .where('key_owner', 'app')
        .where('created_at', '>=', month.start)
        .where('created_at', '<', month.end)
    )
    if (thisMonth + durationMs > pronunciationConfig.monthlySeconds * 1000) return 'teto_mensal'

    return null
  }

  private async record(
    user: Owner,
    provider: PronunciationProvider,
    language: LanguageCode,
    durationMs: number
  ) {
    await PronunciationAssessment.create({
      userId: user.id,
      language,
      provider: provider.name,
      keyOwner: 'app',
      model: provider.model,
      durationMs,
      costUsd: ((durationMs / 60_000) * provider.usdPerMinute).toFixed(5),
      createdAt: DateTime.fromJSDate(this.clock.now()),
    })
  }
}

/**
 * A nota do provedor como a tela vê: cada palavra no lugar dela no texto,
 * como saiu (bem, mais ou menos, treinar) e o som que pesou, com a dica.
 */
export function viewOf(
  recording: Pick<PronunciationRecording, 'text' | 'language'>,
  assessment: Assessment,
  provider: string
): PronunciationView {
  const adapter = getLanguageAdapter(recording.language)
  const places = locateWords(
    recording.text,
    assessment.words.map((word) => word.word)
  )
  return {
    text: recording.text,
    score: assessment.score,
    provider,
    words: assessment.words.map((word, at) => {
      const { start, end } = places[at]!
      const sound = soundToMention(word.sounds, adapter)
      const guide = sound ? adapter.soundGuide(sound.sound) : null
      return {
        word: start >= 0 ? recording.text.slice(start, end) : word.word,
        start,
        end,
        score: word.score,
        level: pronunciationLevel(word.score, word.sounds, adapter),
        sound: sound ? { ...sound, ...guide } : null,
        offsetMs: word.offsetMs,
        durationMs: word.durationMs,
      }
    }),
  }
}

/**
 * A taxa do WAV, se é o que o provedor aceita (PCM 16 bits, mono, 16 ou
 * 8 kHz); senão null. Lê só o cabeçalho "fmt ".
 */
export function wavSampleRate(bytes: Uint8Array): number | null {
  if (bytes.length < 44) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null
  let at = 12
  while (at + 8 <= bytes.length) {
    const size = view.getUint32(at + 4, true)
    if (tag(at) === 'fmt ') {
      if (at + 24 > bytes.length) return null
      const format = view.getUint16(at + 8, true)
      const channels = view.getUint16(at + 10, true)
      const rate = view.getUint32(at + 12, true)
      const bits = view.getUint16(at + 22, true)
      return format === 1 && channels === 1 && bits === 16 && SAMPLE_RATES.includes(rate)
        ? rate
        : null
    }
    at += 8 + size + (size % 2)
  }
  return null
}

async function sumMs(query: { sum(column: string): any }) {
  const rows = (await query.sum('duration_ms as total')) as { $extras: { total: string | null } }[]
  return Number(rows[0]?.$extras.total ?? 0)
}
