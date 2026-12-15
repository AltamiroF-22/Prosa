import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import { DateTime } from 'luxon'
import {
  MAX_SPEECH_MS,
  type AudioErrorCode,
  type AudioUnavailable,
  type LanguageCode,
  type SpeechSettingsView,
  type TranscriptionView,
} from '@prosa/shared'
import speechConfig from '#config/speech'
import type { KeyOwner } from '#models/audio_generation'
import type { Owner } from '#models/mixins/owned_by_user'
import SpeechTranscription from '#models/speech_transcription'
import TranscriptionUnavailableException from '#exceptions/transcription_unavailable_exception'
import Clock from '#services/clock'
import ApiKeyStore from '#services/keys/api_key_store'
import SttProviders from '#services/speech/stt_providers'
import { SttError, type SttProvider } from '#services/speech/stt_provider'

export interface Recording {
  audio: Uint8Array<ArrayBuffer>
  contentType: string
  filename: string
  language: LanguageCode
  /** Quanto durou a gravação, medido no navegador (é o que se cobra e se limita). */
  durationMs: number
}

type Attempt = AudioUnavailable['attempts'][number]

/**
 * A resposta falada vira texto (VUL-38). Fora do core: o motor de revisão
 * só vê o texto que a pessoa confirma.
 *
 * Para cada gravação, provedor por provedor (SttProviders), primeiro a
 * chave do próprio usuário e depois a do app, que respeita o limite do dia
 * por usuário e o teto do mês. A gravação passa direto ao provedor e não é
 * guardada; fica só o registro (quem, quanto tempo, com a chave de quem).
 */
@inject()
export default class TranscriptionService {
  constructor(
    private clock: Clock,
    private providers: SttProviders,
    private keys: ApiKeyStore
  ) {}

  async transcribe(user: Owner, recording: Recording): Promise<TranscriptionView> {
    const durationMs = Math.min(Math.max(Math.round(recording.durationMs), 1), MAX_SPEECH_MS)
    const attempts: Attempt[] = []

    for (const provider of this.providers.list) {
      for (const key of await this.keysFor(user, provider)) {
        if (key.owner === 'app') {
          const blocked = await this.appKeyBlocked(user, durationMs)
          if (blocked) {
            attempts.push({ provider: provider.name, code: blocked })
            continue
          }
        }

        try {
          const transcript = await provider.transcribe({
            audio: recording.audio,
            contentType: recording.contentType,
            filename: recording.filename,
            language: recording.language,
            apiKey: key.apiKey,
          })
          await this.record(user, provider, recording.language, key.owner, durationMs)
          return { text: transcript.text, provider: provider.name }
        } catch (error) {
          if (!(error instanceof SttError)) {
            logger.error({ err: error, provider: provider.name }, 'falha inesperada na transcrição')
          }
          const code = error instanceof SttError ? error.code : 'provedor_fora'
          attempts.push({ provider: provider.name, code })
          // provedor fora do ar: a outra chave não vai adiantar
          if (code === 'provedor_fora') break
        }
      }
      if (!attempts.some((attempt) => attempt.provider === provider.name)) {
        attempts.push({ provider: provider.name, code: 'nao_configurado' })
      }
    }

    // nada deu: o motivo é o da primeira tentativa (em geral, a chave do usuário)
    throw new TranscriptionUnavailableException(attempts[0]?.code ?? 'nao_configurado', attempts)
  }

  /** Se dá para responder falando agora: o botão "Falar" só aparece com isto. */
  async settings(user: Owner): Promise<Omit<SpeechSettingsView, 'pronunciation'>> {
    let available = false
    for (const provider of this.providers.list) {
      if (await this.keys.keyFor(user, provider.name)) available = true
      else if (provider.appKey && !(await this.appKeyBlocked(user, 1))) available = true
      if (available) break
    }
    return {
      available,
      appSecondsToday: Math.round((await this.appMsToday(user)) / 1000),
      appDailySeconds: speechConfig.userDailySeconds,
      maxMs: MAX_SPEECH_MS,
    }
  }

  /** As chaves para o provedor, na ordem: a do usuário, depois a do app. */
  private async keysFor(user: Owner, provider: SttProvider) {
    const keys: { owner: KeyOwner; apiKey: string }[] = []
    const own = await this.keys.keyFor(user, provider.name)
    if (own) keys.push({ owner: 'user', apiKey: own })
    if (provider.appKey) keys.push({ owner: 'app', apiKey: provider.appKey })
    return keys
  }

  /** O motivo para não usar a chave do app agora, ou null. */
  private async appKeyBlocked(user: Owner, durationMs: number): Promise<AudioErrorCode | null> {
    if ((await this.appMsToday(user)) + durationMs > speechConfig.userDailySeconds * 1000) {
      return 'limite_usuario'
    }

    const month = this.clock.studyMonth()
    const usedThisMonth = await sumMs(
      // soma de todos os usuários: o teto é do app
      SpeechTranscription.query()
        .where('key_owner', 'app')
        .where('created_at', '>=', month.start)
        .where('created_at', '<', month.end)
    )
    if (usedThisMonth + durationMs > speechConfig.monthlySeconds * 1000) return 'teto_mensal'

    return null
  }

  private async appMsToday(user: Owner) {
    const day = this.clock.studyDay()
    return sumMs(
      SpeechTranscription.ownedBy(user)
        .where('key_owner', 'app')
        .where('created_at', '>=', day.start)
        .where('created_at', '<', day.end)
    )
  }

  private async record(
    user: Owner,
    provider: SttProvider,
    language: LanguageCode,
    keyOwner: KeyOwner,
    durationMs: number
  ) {
    await SpeechTranscription.create({
      userId: user.id,
      language,
      provider: provider.name,
      keyOwner,
      model: provider.model,
      durationMs,
      costUsd: ((durationMs / 60_000) * provider.usdPerMinute).toFixed(5),
      createdAt: DateTime.fromJSDate(this.clock.now()),
    })
  }
}

async function sumMs(query: { sum(column: string): any }) {
  const rows = (await query.sum('duration_ms as total')) as { $extras: { total: string | null } }[]
  return Number(rows[0]?.$extras.total ?? 0)
}
