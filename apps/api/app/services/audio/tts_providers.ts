import audioConfig from '#config/audio'
import ElevenLabsProvider from '#services/audio/elevenlabs_provider'
import type { TtsProvider } from '#services/audio/tts_provider'

/**
 * Os provedores de voz, na ordem de tentativa. Para um provedor novo,
 * acrescente a implementação aqui.
 *
 * O construtor não recebe nada: é o container que cria esta classe, e ele
 * não sabe o que passar num parâmetro. Os testes trocam a lista por
 * provedores simulados com
 * `app.container.swap(TtsProviders, () => TtsProviders.with([...]))`:
 * nenhum teste chama a ElevenLabs de verdade.
 */
export default class TtsProviders {
  list: readonly TtsProvider[] = [new ElevenLabsProvider(audioConfig.elevenlabs)]

  static with(list: readonly TtsProvider[]) {
    const providers = new TtsProviders()
    providers.list = list
    return providers
  }

  find(name: string) {
    return this.list.find((provider) => provider.name === name) ?? null
  }
}
