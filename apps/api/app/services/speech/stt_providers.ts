import speechConfig from '#config/speech'
import ElevenLabsSttProvider from '#services/speech/elevenlabs_stt_provider'
import type { SttProvider } from '#services/speech/stt_provider'

/**
 * Os provedores de transcrição, na ordem de tentativa. Para um provedor
 * novo (a OpenAI, a Azure), acrescente a implementação aqui.
 *
 * O construtor não recebe nada: é o container que cria esta classe. Os
 * testes trocam a lista com
 * `app.container.swap(SttProviders, () => SttProviders.with([...]))`:
 * nenhum teste chama a ElevenLabs de verdade.
 */
export default class SttProviders {
  list: readonly SttProvider[] = [new ElevenLabsSttProvider(speechConfig.elevenlabs)]

  static with(list: readonly SttProvider[]) {
    const providers = new SttProviders()
    providers.list = list
    return providers
  }
}
