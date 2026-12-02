import type { ApplicationService } from '@adonisjs/core/types'

/**
 * Ao subir a API (servidor web), retoma a análise das marcas que ficaram
 * `analisando`: a fila da análise vive dentro do processo, e um deploy ou
 * uma queda no meio não pode deixar marca esperando para sempre.
 */
export default class AnalysisProvider {
  constructor(protected app: ApplicationService) {}

  async ready() {
    const { default: AnalysisQueue } = await import('#services/ai/analysis_queue')
    const queue = await this.app.container.make(AnalysisQueue)
    await queue.resume()
  }
}
