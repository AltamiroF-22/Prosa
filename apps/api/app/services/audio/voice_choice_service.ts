import { inject } from '@adonisjs/core'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import type { AudioErrorCode, AudioVoicesView, LanguageCode, VoiceOption } from '@prosa/shared'
import UserVoice from '#models/user_voice'
import type { Owner } from '#models/mixins/owned_by_user'
import AudioUnavailableException from '#exceptions/audio_unavailable_exception'
import Clock from '#services/clock'
import AudioKeyService from '#services/audio/audio_key_service'
import TtsProviders from '#services/audio/tts_providers'
import { TtsError, type TtsProvider } from '#services/audio/tts_provider'

type Listed = { keyOwner: 'user' | 'app'; voices: VoiceOption[] } | { error: AudioErrorCode }

/**
 * A voz gerada que cada usuário escolhe por idioma (tela Configurações).
 *
 * A lista vem da conta da chave que gera o áudio dele: a própria, se ele
 * cadastrou, ou a do app. Escolher só aceita uma voz dessa lista. Quem não
 * escolheu ouve a voz padrão do app (config/audio.ts); a escolha vale antes
 * dela no AudioService.
 */
@inject()
export default class VoiceChoiceService {
  constructor(
    private clock: Clock,
    private providers: TtsProviders,
    private keys: AudioKeyService
  ) {}

  /** A voz escolhida em cada provedor (nome do provedor → id da voz). */
  async chosen(user: Owner, language: LanguageCode): Promise<Map<string, string>> {
    const rows = await UserVoice.ownedBy(user).where('language', language)
    return new Map(rows.map((row) => [row.provider, row.voiceId]))
  }

  async view(user: Owner, language: LanguageCode): Promise<AudioVoicesView> {
    const provider = this.provider()
    return this.build(
      user,
      language,
      provider,
      provider ? await this.list(user, provider, language) : null
    )
  }

  async save(user: Owner, language: LanguageCode, voiceId: string): Promise<AudioVoicesView> {
    const provider = this.provider()
    if (!provider) throw new AudioUnavailableException('nao_configurado')

    const listed = await this.list(user, provider, language)
    if ('error' in listed) {
      throw new AudioUnavailableException(listed.error, [
        { provider: provider.name, code: listed.error },
      ])
    }
    const voice = listed.voices.find((option) => option.id === voiceId)
    if (!voice) {
      throw new errors.E_VALIDATION_ERROR([
        {
          field: 'voiceId',
          rule: 'voice',
          message: 'Essa voz não está na conta da chave de voz em uso.',
        },
      ])
    }

    const now = DateTime.fromJSDate(this.clock.now())
    const existing = await UserVoice.ownedBy(user)
      .where('language', language)
      .where('provider', provider.name)
      .first()
    if (existing) {
      await existing.merge({ voiceId: voice.id, voiceName: voice.name, updatedAt: now }).save()
    } else {
      await UserVoice.create({
        userId: user.id,
        language,
        provider: provider.name,
        voiceId: voice.id,
        voiceName: voice.name,
        createdAt: now,
        updatedAt: now,
      })
    }
    return this.build(user, language, provider, listed)
  }

  /** Volta para a voz padrão do app. */
  async remove(user: Owner, language: LanguageCode): Promise<AudioVoicesView> {
    await UserVoice.ownedBy(user).where('language', language).delete()
    return this.view(user, language)
  }

  /** O provedor da escolha: o primeiro da ordem, que é quem gera primeiro. */
  private provider(): TtsProvider | null {
    return this.providers.list[0] ?? null
  }

  private async list(user: Owner, provider: TtsProvider, language: LanguageCode): Promise<Listed> {
    const own = await this.keys.keyFor(user, provider.name)
    const key = own
      ? { owner: 'user' as const, apiKey: own }
      : provider.appKey
        ? { owner: 'app' as const, apiKey: provider.appKey }
        : null
    if (!key) return { error: 'nao_configurado' }

    try {
      return { keyOwner: key.owner, voices: await provider.listVoices(key.apiKey, language) }
    } catch (error) {
      if (!(error instanceof TtsError)) throw error
      return { error: error.code === 'voz_indisponivel' ? 'provedor_fora' : error.code }
    }
  }

  private async build(
    user: Owner,
    language: LanguageCode,
    provider: TtsProvider | null,
    listed: Listed | null
  ): Promise<AudioVoicesView> {
    const row = provider
      ? await UserVoice.ownedBy(user)
          .where('language', language)
          .where('provider', provider.name)
          .first()
      : null
    return {
      language,
      provider: provider?.name ?? null,
      keyOwner: listed && 'keyOwner' in listed ? listed.keyOwner : null,
      voices: listed && 'voices' in listed ? listed.voices : [],
      selected: row ? { id: row.voiceId, name: row.voiceName } : null,
      defaultVoiceId: provider?.defaultVoices(language)[0] ?? null,
      error: listed ? ('error' in listed ? listed.error : null) : 'nao_configurado',
    }
  }
}
