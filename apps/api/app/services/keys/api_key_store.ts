import { inject } from '@adonisjs/core'
import encryption from '@adonisjs/core/services/encryption'
import { DateTime } from 'luxon'
import type { ProviderKeyView } from '@prosa/shared'
import UserApiKey from '#models/user_api_key'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'

/**
 * As chaves que cada usuário traz (BYOK), de qualquer provedor (voz ou
 * IA). Ficam cifradas com a APP_KEY e só saem daqui decifradas para o
 * serviço que chama o provedor; para a tela, só os 4 últimos caracteres.
 *
 * Quem confere a chave no provedor antes de guardar é o serviço de cada
 * tipo (AudioKeyService, AiKeyService).
 */
@inject()
export default class ApiKeyStore {
  constructor(private clock: Clock) {}

  /** A chave do usuário para o provedor, decifrada, ou null. */
  async keyFor(user: Owner, provider: string): Promise<string | null> {
    const row = await this.find(user, provider)
    if (!row) return null
    return encryption.decrypt<string>(row.apiKeyEncrypted) ?? null
  }

  async find(user: Owner, provider: string) {
    return UserApiKey.ownedBy(user).where('provider', provider).first()
  }

  /** O que a tela vê da chave: se existe, o final e quando foi salva. */
  async view(user: Owner, provider: string): Promise<ProviderKeyView> {
    const row = await this.find(user, provider)
    return {
      hasKey: Boolean(row),
      last4: row?.keySuffix ?? null,
      updatedAt: row?.updatedAt.toISO() ?? null,
    }
  }

  /** Guarda a chave (já conferida), trocando a anterior, se houver. */
  async put(user: Owner, provider: string, apiKey: string) {
    const now = DateTime.fromJSDate(this.clock.now())
    const values = {
      apiKeyEncrypted: encryption.encrypt(apiKey),
      keySuffix: apiKey.slice(-4),
      updatedAt: now,
    }
    const existing = await this.find(user, provider)
    if (existing) return existing.merge(values).save()
    return UserApiKey.create({ userId: user.id, provider, createdAt: now, ...values })
  }

  async remove(user: Owner, provider: string) {
    await UserApiKey.ownedBy(user).where('provider', provider).delete()
  }
}
