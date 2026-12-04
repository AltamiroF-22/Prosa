import { inject } from '@adonisjs/core'
import { errors } from '@vinejs/vine'
import type { Owner } from '#models/mixins/owned_by_user'
import ApiKeyStore from '#services/keys/api_key_store'
import TtsProviders from '#services/audio/tts_providers'
import { TtsError } from '#services/audio/tts_provider'
import AudioUnavailableException from '#exceptions/audio_unavailable_exception'

const invalid = (message: string) =>
  new errors.E_VALIDATION_ERROR([{ field: 'apiKey', rule: 'provider', message }])

/**
 * A chave de voz que cada usuário traz (BYOK). Só aceita provedores de
 * voz: a chave fica no ApiKeyStore, junto com as de IA.
 */
@inject()
export default class AudioKeyService {
  constructor(
    private store: ApiKeyStore,
    private providers: TtsProviders
  ) {}

  /** A chave do usuário para o provedor de voz, decifrada, ou null. */
  async keyFor(user: Owner, provider: string): Promise<string | null> {
    if (!this.providers.find(provider)) return null
    return this.store.keyFor(user, provider)
  }

  async view(user: Owner, provider: string) {
    return this.store.view(user, provider)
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

    return this.store.put(user, provider.name, apiKey)
  }

  /** Apaga só chave de provedor de voz (a rota não apaga a chave da IA). */
  async remove(user: Owner, provider: string) {
    if (!this.providers.find(provider)) return
    await this.store.remove(user, provider)
  }
}
