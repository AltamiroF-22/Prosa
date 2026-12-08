import { createHash, randomUUID } from 'node:crypto'
import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import type {
  AudioClipView,
  AudioErrorCode,
  AudioSettingsView,
  AudioUnavailable,
  LanguageCode,
  VoiceRef,
} from '@prosa/shared'
import audioConfig from '#config/audio'
import AudioClip from '#models/audio_clip'
import AudioGeneration, { type KeyOwner } from '#models/audio_generation'
import type { Owner } from '#models/mixins/owned_by_user'
import AudioUnavailableException from '#exceptions/audio_unavailable_exception'
import Clock from '#services/clock'
import AudioKeyService from '#services/audio/audio_key_service'
import TtsProviders from '#services/audio/tts_providers'
import VoiceChoiceService from '#services/audio/voice_choice_service'
import {
  TtsError,
  type CharAlignment,
  type SpeechContext,
  type SynthesizedAudio,
  type TtsErrorCode,
  type TtsProvider,
} from '#services/audio/tts_provider'

export interface AudioRequest {
  text: string
  language: LanguageCode
  /** Só esta voz, sem a escolhida nem a padrão (a amostra em Configurações). */
  voice?: VoiceRef
}

/** Um pedaço do texto do leitor: com o tempo de cada caractere e o texto em volta. */
export interface TimedAudioRequest {
  text: string
  language: LanguageCode
  /** Não entra na chave do cache: o mesmo pedaço é o mesmo arquivo. */
  context?: SpeechContext
}

/** O áudio e o tempo de cada caractere do texto (como foi normalizado). */
export interface TimedClip {
  view: AudioClipView
  /** Null: o provedor não deu o tempo. */
  alignment: CharAlignment | null
}

interface Resolve {
  text: string
  language: LanguageCode
  voice?: VoiceRef
  timed: boolean
  context?: SpeechContext
}

/** A chave do cache: o mesmo texto com a mesma voz e o mesmo modelo é o mesmo arquivo. */
export function audioCacheKey(
  provider: string,
  voiceId: string,
  model: string,
  language: LanguageCode,
  text: string
) {
  return createHash('sha256')
    .update(JSON.stringify([provider, voiceId, model, language, text]))
    .digest('hex')
}

/** O texto como entra no cache: mesma forma Unicode, sem espaços nas pontas. */
export function normalizeSpeechText(text: string) {
  return text.normalize('NFC').trim()
}

/** Caracteres como os provedores cobram (pontos de código, não unidades UTF-16). */
const countChars = (text: string) => [...text].length

type Attempt = AudioUnavailable['attempts'][number]

interface Candidate {
  provider: TtsProvider
  voiceId: string
  cacheKey: string
}

/**
 * Áudio gerado no servidor, fora do core. Para cada pedido:
 *
 * 1. o arquivo já gerado para esse usuário, texto e voz (não gasta nada);
 * 2. cada provedor, na ordem de TtsProviders. Em cada um, primeiro a chave
 *    do próprio usuário e depois a chave do app, que respeita o limite do
 *    dia por usuário e o teto do mês;
 * 3. nada deu: AudioUnavailableException com o motivo, e o front cai para
 *    a voz do navegador.
 *
 * A voz escolhida pelo usuário em Configurações vem antes das padrão: o
 * arquivo de uma voz padrão só toca quando a escolhida não está salva nem
 * dá para gerar com ela.
 *
 * A gravação humana do mandarim (palavra solta) vem antes disso, no front.
 */
@inject()
export default class AudioService {
  /** Pedidos iguais ao mesmo tempo esperam a mesma geração. */
  private static inFlight = new Map<string, Promise<TimedClip>>()

  constructor(
    private clock: Clock,
    private providers: TtsProviders,
    private keys: AudioKeyService,
    private choices: VoiceChoiceService
  ) {}

  async clip(user: Owner, request: AudioRequest): Promise<AudioClipView> {
    const { view } = await this.obtain(user, { ...request, timed: false })
    return view
  }

  /**
   * O áudio com o tempo de cada caractere (o leitor). Um arquivo já salvo
   * sem o tempo não serve: é gerado de novo e a linha do cache é trocada.
   */
  async timedClip(user: Owner, request: TimedAudioRequest): Promise<TimedClip> {
    return this.obtain(user, { ...request, timed: true })
  }

  private obtain(user: Owner, request: Resolve): Promise<TimedClip> {
    const text = normalizeSpeechText(request.text)
    const voice = request.voice ? `${request.voice.provider}:${request.voice.voiceId}` : ''
    const flightKey = [user.id, request.language, voice, request.timed, text].join('\u0000')

    const pending = AudioService.inFlight.get(flightKey)
    if (pending) return pending

    const promise = this.resolve(user, { ...request, text }).finally(() =>
      AudioService.inFlight.delete(flightKey)
    )
    AudioService.inFlight.set(flightKey, promise)
    return promise
  }

  async settings(user: Owner): Promise<AudioSettingsView> {
    return {
      elevenlabs: await this.keys.view(user, 'elevenlabs'),
      appKeyAvailable: this.providers.list.some((provider) => provider.appKey),
      appKeyUsedToday: await this.appCharsToday(user),
      appKeyDailyLimit: audioConfig.userDailyChars,
      maxTextChars: audioConfig.maxTextChars,
    }
  }

  private async resolve(user: Owner, request: Resolve): Promise<TimedClip> {
    const { text, language, voice, timed } = request
    const chosen = voice ? new Map<string, string>() : await this.choices.chosen(user, language)
    const candidate = (provider: TtsProvider, voiceId: string): Candidate => ({
      provider,
      voiceId,
      cacheKey: audioCacheKey(provider.name, voiceId, provider.model, language, text),
    })

    // A voz pedida (amostra) ou a escolhida vem primeiro; as padrão, depois
    const preferred: Candidate[] = []
    const fallback: Candidate[] = []
    for (const provider of this.providers.list) {
      if (voice) {
        if (voice.provider === provider.name) preferred.push(candidate(provider, voice.voiceId))
        continue
      }
      const own = chosen.get(provider.name)
      if (own) preferred.push(candidate(provider, own))
      for (const voiceId of provider.defaultVoices(language)) {
        if (voiceId !== own) fallback.push(candidate(provider, voiceId))
      }
    }
    if (preferred.length + fallback.length === 0) {
      throw new AudioUnavailableException('nao_configurado')
    }

    const attempts: Attempt[] = []
    for (const tier of [preferred, fallback]) {
      if (tier.length === 0) continue
      const cached = await this.fromCache(user, tier, timed)
      if (cached) return cached
      const generated = await this.generate(user, tier, request, attempts)
      if (generated) return generated
    }

    // nada deu: o motivo é o da primeira tentativa (em geral, a chave do usuário)
    throw new AudioUnavailableException(attempts[0]?.code ?? 'nao_configurado', attempts)
  }

  /** O arquivo já gerado com uma das vozes, na ordem delas. Com `timed`, só o que tem o tempo. */
  private async fromCache(
    user: Owner,
    candidates: Candidate[],
    timed: boolean
  ): Promise<TimedClip | null> {
    const cached = await AudioClip.ownedBy(user).whereIn(
      'cache_key',
      candidates.map((candidate) => candidate.cacheKey)
    )
    for (const candidate of candidates) {
      const hit = cached.find((clip) => clip.cacheKey === candidate.cacheKey)
      if (!hit || (timed && !hit.alignment)) continue
      return {
        view: { url: await this.url(hit), cached: true, provider: hit.provider },
        alignment: hit.alignment,
      }
    }
    return null
  }

  /** Gera com as vozes dadas: provedor por provedor, chave por chave. */
  private async generate(
    user: Owner,
    candidates: Candidate[],
    request: Resolve,
    attempts: Attempt[]
  ): Promise<TimedClip | null> {
    const { text, language } = request
    const chars = countChars(text)

    for (const provider of this.providers.list) {
      const voices = candidates
        .filter((candidate) => candidate.provider === provider)
        .map((candidate) => candidate.voiceId)
      if (voices.length === 0) continue

      const keys: { owner: KeyOwner; apiKey: string }[] = []
      const own = await this.keys.keyFor(user, provider.name)
      if (own) keys.push({ owner: 'user', apiKey: own })
      if (provider.appKey) keys.push({ owner: 'app', apiKey: provider.appKey })
      if (keys.length === 0) {
        attempts.push({ provider: provider.name, code: 'nao_configurado' })
        continue
      }

      for (const key of keys) {
        if (key.owner === 'app') {
          const blocked = await this.appKeyBlocked(user, chars)
          if (blocked) {
            attempts.push({ provider: provider.name, code: blocked })
            continue
          }
        }

        const outcome = await this.tryVoices(provider, voices, request, key.apiKey)
        if ('audio' in outcome) {
          const clip = await this.store(user, {
            provider,
            voiceId: outcome.voiceId,
            language,
            text,
            chars,
            keyOwner: key.owner,
            audio: outcome.audio,
          })
          return {
            view: { url: await this.url(clip), cached: false, provider: provider.name },
            alignment: clip.alignment,
          }
        }

        attempts.push({ provider: provider.name, code: outcome.code })
        // provedor fora do ar: a outra chave não vai adiantar
        if (outcome.code === 'provedor_fora') break
      }
    }
    return null
  }

  /** Tenta as vozes candidatas com uma chave; passa para a próxima voz só se a voz não serve. */
  private async tryVoices(
    provider: TtsProvider,
    voices: readonly string[],
    { text, language, timed, context }: Resolve,
    apiKey: string
  ): Promise<{ voiceId: string; audio: SynthesizedAudio } | { code: AudioErrorCode }> {
    for (const voiceId of voices) {
      try {
        const audio = await provider.synthesize({
          text,
          language,
          voiceId,
          apiKey,
          ...(timed ? { timed, context } : {}),
        })
        return { voiceId, audio }
      } catch (error) {
        const code: TtsErrorCode = error instanceof TtsError ? error.code : 'provedor_fora'
        if (!(error instanceof TtsError)) {
          logger.error(
            { err: error, provider: provider.name },
            'falha inesperada no provedor de voz'
          )
        }
        if (code !== 'voz_indisponivel') return { code }
      }
    }
    // nenhuma voz candidata serve com essa chave
    return { code: 'nao_configurado' }
  }

  /** O motivo para não usar a chave do app agora, ou null. */
  private async appKeyBlocked(user: Owner, chars: number): Promise<AudioErrorCode | null> {
    if ((await this.appCharsToday(user)) + chars > audioConfig.userDailyChars) {
      return 'limite_usuario'
    }

    const month = this.clock.studyMonth()
    const usedThisMonth = await sumChars(
      // soma de todos os usuários: o teto é do app
      AudioGeneration.query()
        .where('key_owner', 'app')
        .where('created_at', '>=', month.start)
        .where('created_at', '<', month.end)
    )
    if (usedThisMonth + chars > audioConfig.monthlyChars) return 'teto_mensal'

    return null
  }

  private async appCharsToday(user: Owner) {
    const day = this.clock.studyDay()
    return sumChars(
      AudioGeneration.ownedBy(user)
        .where('key_owner', 'app')
        .where('created_at', '>=', day.start)
        .where('created_at', '<', day.end)
    )
  }

  private async store(
    user: Owner,
    generated: {
      provider: TtsProvider
      voiceId: string
      language: LanguageCode
      text: string
      chars: number
      keyOwner: KeyOwner
      audio: SynthesizedAudio
    }
  ) {
    const { provider, voiceId, language, text, chars, keyOwner, audio } = generated
    // nome aleatório: o link não dá para adivinhar a partir do texto
    const path = `audio/${user.id}/${randomUUID()}.${audio.extension}`
    await drive.use().put(path, audio.audio, { contentType: audio.contentType })

    const now = DateTime.fromJSDate(this.clock.now())
    const cacheKey = audioCacheKey(provider.name, voiceId, provider.model, language, text)
    const alignment = audio.alignment ?? null

    const { clip, replaced } = await db.transaction(async (trx) => {
      // já salvo sem o tempo: a mesma linha passa a apontar para o arquivo novo
      const old = await AudioClip.ownedBy(user, { client: trx })
        .where('cache_key', cacheKey)
        .first()
      const replacedPath = old?.path ?? null
      let saved: AudioClip
      if (old) {
        saved = await old
          .merge({ path, chars, alignment, createdAt: now })
          .useTransaction(trx)
          .save()
      } else {
        saved = await AudioClip.create(
          {
            userId: user.id,
            language,
            cacheKey,
            provider: provider.name,
            voiceId,
            model: provider.model,
            text,
            path,
            chars,
            alignment,
            createdAt: now,
          },
          { client: trx }
        )
      }
      await AudioGeneration.create(
        {
          userId: user.id,
          language,
          audioClipId: saved.id,
          provider: provider.name,
          keyOwner,
          voiceId,
          model: provider.model,
          chars,
          costUsd: ((chars / 1000) * provider.usdPer1kChars).toFixed(5),
          createdAt: now,
        },
        { client: trx }
      )
      return { clip: saved, replaced: replacedPath }
    })

    if (replaced) {
      await drive
        .use()
        .delete(replaced)
        .catch((error) => logger.warn({ err: error }, 'não deu para apagar o áudio antigo'))
    }
    return clip
  }

  private url(clip: AudioClip) {
    return drive.use().getSignedUrl(clip.path, { expiresIn: audioConfig.urlExpiresIn })
  }
}

async function sumChars(query: { sum(column: string): any }) {
  const rows = (await query.sum('chars as total')) as { $extras: { total: string | null } }[]
  return Number(rows[0]?.$extras.total ?? 0)
}
