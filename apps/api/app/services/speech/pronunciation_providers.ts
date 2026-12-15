import pronunciationConfig from '#config/pronunciation'
import AzurePronunciationProvider from '#services/speech/azure_pronunciation_provider'
import type { PronunciationProvider } from '#services/speech/pronunciation_provider'

/**
 * Os provedores de nota de pronúncia, na ordem de tentativa. Hoje só o
 * Azure (teste da VUL-26).
 *
 * O construtor não recebe nada: é o container que cria esta classe. Os
 * testes trocam a lista com
 * `app.container.swap(PronunciationProviders, () => PronunciationProviders.with([...]))`:
 * nenhum teste chama o Azure de verdade.
 */
export default class PronunciationProviders {
  list: readonly PronunciationProvider[] = [
    new AzurePronunciationProvider(pronunciationConfig.azure),
  ]

  static with(list: readonly PronunciationProvider[]) {
    const providers = new PronunciationProviders()
    providers.list = list
    return providers
  }
}
