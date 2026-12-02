import { inject } from '@adonisjs/core'
import encryption from '@adonisjs/core/services/encryption'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import UserAudioKey from '#models/user_audio_key'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import TtsProviders from '#services/audio/tts_providers'
import { TtsError } from '#services/audio/tts_provider'
import AudioUnavailableException from '#exceptions/audio_unavailable_exception'

const invalid = (message: string) =>
  new errors.E_VALIDATION_ERROR([{ field: 'apiKey', rule: 'provider', message }])

/**
 * A chave de voz que cada usuário traz (BYOK). Fica cifrada com a
 * APP_KEY e só sai daqui decifrada para o AudioService chamar o
 * provedor; para a tela, só os 4 últimos caracteres.
 */
@inject()
export default class AudioKeyService {
  constructor(
    private clock: Clock,
    private providers: TtsProviders
  ) {}

  /** A chave do usuário para o provedor, decifrada, ou null. */
  async keyFor(user: Owner, provider: string): Promise<string | null> {
    const row = await UserAudioKey.ownedBy(user).where('provider', provider).first()
    if (!row) return null
    return encryption.decrypt<string>(row.apiKeyEncrypted) ?? null
  }

  async find(user: Owner, provider: string) {
    return UserAudioKey.ownedBy(user).where('provider', provider).first()
  }

  /** Confere a chave no provedor e guarda (troca a anterior, se houver). */
  async save(user: Owner, providerName: string, apiKey: string) {
    const provider = this.providers.find(providerName)
    if (!provider) throw invalid('Provedor de voz desconhecido.')

    try {
      await provider.checkKey(apiKey)
    } catch (error) {
      if (error instanceof TtsError && error.code === 'chave_invalida') {
        throw invalid('A ElevenLabs recusou essa chave. Confira se ela foi copiada inteira.')
      }
      if (error instanceof TtsError) {
        // sem crédito ou fora do ar na hora de conferir: não guarda, diz por quê
        const code = error.code === 'voz_indisponivel' ? 'provedor_fora' : error.code
        throw new AudioUnavailableException(code, [{ provider: provider.name, code }])
      }
      throw error
    }

    const now = DateTime.fromJSDate(this.clock.now())
    const values = {
      apiKeyEncrypted: encryption.encrypt(apiKey),
      keySuffix: apiKey.slice(-4),
      updatedAt: now,
    }
    const existing = await this.find(user, provider.name)
    if (existing) {
      return existing.merge(values).save()
    }
    return UserAudioKey.create({
      userId: user.id,
      provider: provider.name,
      createdAt: now,
      ...values,
    })
  }

  async remove(user: Owner, provider: string) {
    await UserAudioKey.ownedBy(user).where('provider', provider).delete()
  }
}
