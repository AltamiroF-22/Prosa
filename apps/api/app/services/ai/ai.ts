import aiConfig from '#config/ai'
import AnthropicProvider from '#services/ai/anthropic_provider'
import type { AiProvider } from '#services/ai/ai_provider'

/**
 * O provedor de IA em uso. O construtor não recebe nada: é o container
 * que cria esta classe. Os testes trocam o provedor com
 * `app.container.swap(Ai, () => Ai.with(provedorFalso))`: nenhum teste
 * chama a Anthropic de verdade.
 */
export default class Ai {
  provider: AiProvider = new AnthropicProvider(aiConfig.anthropic)

  static with(provider: AiProvider) {
    const ai = new Ai()
    ai.provider = provider
    return ai
  }
}
