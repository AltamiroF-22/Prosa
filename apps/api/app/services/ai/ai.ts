import aiConfig from '#config/ai'
import AnthropicProvider from '#services/ai/anthropic_provider'
import OpenAiProvider from '#services/ai/openai_provider'
import type { AiProvider } from '#services/ai/ai_provider'

/**
 * Os provedores de IA, na ordem do app: o primeiro é a IA padrão de quem
 * não escolheu outra, e as chaves do app são tentadas nessa ordem (depois
 * da IA escolhida). Para um provedor novo, acrescente a implementação aqui.
 *
 * O construtor não recebe nada: é o container que cria esta classe. Os
 * testes trocam os provedores com
 * `app.container.swap(Ai, () => Ai.with(provedorFalso))`: nenhum teste
 * chama a Anthropic nem a OpenAI de verdade.
 */
export default class Ai {
  providers: readonly AiProvider[] = [
    new AnthropicProvider(aiConfig.anthropic),
    new OpenAiProvider(aiConfig.openai),
  ]

  static with(...providers: AiProvider[]) {
    const ai = new Ai()
    ai.providers = providers
    return ai
  }

  find(name: string) {
    return this.providers.find((provider) => provider.name === name) ?? null
  }
}
