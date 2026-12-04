import type { ProviderKeyView } from './audio.js'

/**
 * A IA do app (fora do core): a que o usuário escolhe e as chaves dele
 * (tela Configurações). Hoje ela analisa o sentido das marcas do leitor.
 */

/** Um provedor de IA na tela: a chave do usuário e se o app tem chave de reserva. */
export interface AiProviderSettings {
  /** Nome curto do provedor (`anthropic`, `openai`). */
  name: string
  /** Como aparece na tela (ex.: "Claude (Anthropic)"). */
  label: string
  key: ProviderKeyView
  /** O app tem chave deste provedor no servidor. */
  appKey: boolean
}

/** GET /ai/settings */
export interface AiSettingsView {
  /** A IA escolhida (nome do provedor). */
  provider: string
  providers: AiProviderSettings[]
  /**
   * Quem responde agora, na ordem do servidor: as chaves do usuário (a
   * escolhida primeiro) e depois as do app. Null: sem IA, o usuário
   * escolhe o sentido à mão.
   */
  active: { provider: string; keyOwner: 'user' | 'app' } | null
  /** Gasto de hoje com a chave do app, e o limite do dia, em dólar. */
  appKeyUsedTodayUsd: number
  appKeyDailyLimitUsd: number
}
