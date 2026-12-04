import { inject } from '@adonisjs/core'
import { Exception } from '@adonisjs/core/exceptions'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import type { AiSettingsView } from '@prosa/shared'
import aiConfig from '#config/ai'
import AiCall, { type AiKeyOwner } from '#models/ai_call'
import UserAiSetting from '#models/user_ai_setting'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import ApiKeyStore from '#services/keys/api_key_store'
import Ai from '#services/ai/ai'
import { AiError, type AiProvider } from '#services/ai/ai_provider'

/** Uma chave para chamar a IA: o provedor, a chave e de quem ela é. */
export interface AiKey {
  provider: AiProvider
  apiKey: string
  owner: AiKeyOwner
}

const invalid = (field: string, message: string) =>
  new errors.E_VALIDATION_ERROR([{ field, rule: 'provider', message }])

/**
 * A IA de cada usuário (tela Configurações): qual ele escolheu (Claude ou
 * ChatGPT), as chaves dele e o gasto com a chave do app.
 *
 * A ordem das chaves é decidida só aqui (`keys`): primeiro as do usuário,
 * a da IA escolhida antes; depois as do app, que têm limite de gasto,
 * também com a escolhida antes. As chaves ficam no ApiKeyStore, junto com
 * as de voz.
 */
@inject()
export default class AiKeyService {
  constructor(
    private clock: Clock,
    private ai: Ai,
    private store: ApiKeyStore
  ) {}

  /** As chaves para chamar a IA, na ordem. Vazio: sem IA para este usuário. */
  async keys(user: Owner): Promise<AiKey[]> {
    const chosen = await this.chosen(user)
    const ordered = [
      ...this.ai.providers.filter((provider) => provider.name === chosen),
      ...this.ai.providers.filter((provider) => provider.name !== chosen),
    ]

    const keys: AiKey[] = []
    for (const provider of ordered) {
      const own = await this.store.keyFor(user, provider.name)
      if (own) keys.push({ provider, apiKey: own, owner: 'user' })
    }
    for (const provider of ordered) {
      if (provider.appKey) keys.push({ provider, apiKey: provider.appKey, owner: 'app' })
    }
    return keys
  }

  /** Há IA para este usuário: a chave dele ou a do app. */
  async available(user: Owner) {
    const keys = await this.keys(user)
    return keys.length > 0
  }

  /** A IA escolhida; sem escolha, a primeira do app. */
  async chosen(user: Owner): Promise<string> {
    const row = await UserAiSetting.ownedBy(user).first()
    if (row && this.ai.find(row.provider)) return row.provider
    return this.ai.providers[0]?.name ?? ''
  }

  async settings(user: Owner): Promise<AiSettingsView> {
    const keys = await this.keys(user)
    const { today } = await this.spending(user)
    return {
      provider: await this.chosen(user),
      providers: await Promise.all(
        this.ai.providers.map(async (provider) => ({
          name: provider.name,
          label: provider.label,
          key: await this.store.view(user, provider.name),
          appKey: Boolean(provider.appKey),
        }))
      ),
      active: keys[0] ? { provider: keys[0].provider.name, keyOwner: keys[0].owner } : null,
      appKeyUsedTodayUsd: today,
      appKeyDailyLimitUsd: aiConfig.userDailyUsd,
    }
  }

  async choose(user: Owner, providerName: string) {
    const provider = this.ai.find(providerName)
    if (!provider) throw invalid('provider', 'IA desconhecida.')

    const now = DateTime.fromJSDate(this.clock.now())
    const existing = await UserAiSetting.ownedBy(user).first()
    if (existing) {
      await existing.merge({ provider: provider.name, updatedAt: now }).save()
    } else {
      await UserAiSetting.create({
        userId: user.id,
        provider: provider.name,
        createdAt: now,
        updatedAt: now,
      })
    }
    return this.settings(user)
  }

  /** Confere a chave no provedor (sem gastar tokens) e guarda. */
  async saveKey(user: Owner, providerName: string, apiKey: string) {
    const provider = this.ai.find(providerName)
    if (!provider) throw invalid('apiKey', 'IA desconhecida.')

    try {
      await provider.checkKey(apiKey)
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      if (error.code === 'chave_invalida') {
        throw invalid(
          'apiKey',
          `${provider.label} recusou essa chave. Confira se ela foi copiada inteira.`
        )
      }
      // sem crédito ou fora do ar na hora de conferir: não guarda, diz por quê
      throw new Exception(
        error.code === 'sem_credito'
          ? `A conta de ${provider.label} está sem crédito.`
          : `Não deu para conferir a chave em ${provider.label} agora. Tente de novo em instantes.`,
        { status: 503, code: `E_AI_${error.code.toUpperCase()}` }
      )
    }

    await this.store.put(user, provider.name, apiKey)
    return this.settings(user)
  }

  /** Apaga só chave de IA (a rota não apaga a chave de voz). */
  async removeKey(user: Owner, providerName: string) {
    if (this.ai.find(providerName)) await this.store.remove(user, providerName)
    return this.settings(user)
  }

  /**
   * Quanto o usuário gastou hoje (dia de estudo) e o app no mês, em dólar,
   * só com as chaves do app: a chave do usuário não entra nos limites.
   */
  async spending(user: Owner) {
    const day = this.clock.studyDay()
    const month = this.clock.studyMonth()
    const sum = async (query: ReturnType<typeof AiCall.query>) => {
      const rows = (await query.where('key_owner', 'app').sum('cost_usd as total')) as {
        $extras: { total: string | null }
      }[]
      return Number(rows[0]?.$extras.total ?? 0)
    }
    return {
      today: await sum(
        AiCall.ownedBy(user).where('created_at', '>=', day.start).where('created_at', '<', day.end)
      ),
      // soma de todos os usuários: o teto é do app
      month: await sum(
        AiCall.query().where('created_at', '>=', month.start).where('created_at', '<', month.end)
      ),
    }
  }

  /** O motivo para não usar as chaves do app agora, ou null. */
  async appKeyBlocked(user: Owner): Promise<'limite_usuario' | 'teto_mensal' | null> {
    const { today, month } = await this.spending(user)
    if (today >= aiConfig.userDailyUsd) return 'limite_usuario'
    if (month >= aiConfig.monthlyUsd) return 'teto_mensal'
    return null
  }
}
