import audioConfig from '#config/audio'
import ElevenLabsProvider from '#services/audio/elevenlabs_provider'
import type { TtsProvider } from '#services/audio/tts_provider'

/**
 * Os provedores de voz, na ordem de tentativa. Para um provedor novo,
 * acrescente a implementação aqui. Os testes trocam a lista por
 * provedores simulados com `app.container.swap(TtsProviders, …)`:
 * nenhum teste chama a ElevenLabs de verdade.
 */
export default class TtsProviders {
  readonly list: readonly TtsProvider[]

  constructor(list?: readonly TtsProvider[]) {
    this.list = list ?? [new ElevenLabsProvider(audioConfig.elevenlabs)]
  }

  find(name: string) {
    return this.list.find((provider) => provider.name === name) ?? null
  }
}
