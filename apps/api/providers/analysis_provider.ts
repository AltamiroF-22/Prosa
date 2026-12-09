import type { ApplicationService } from '@adonisjs/core/types'

/**
 * Ao subir a API (servidor web), retoma as filas da IA, que vivem dentro do
 * processo: a análise das marcas que ficaram `analisando` e a criação dos
 * cards das notas que ficaram `gerando`. Um deploy ou uma queda no meio não
 * pode deixar nada esperando para sempre.
 */
export default class AnalysisProvider {
  constructor(protected app: ApplicationService) {}

  async ready() {
    const { default: AnalysisQueue } = await import('#services/ai/analysis_queue')
    const { default: CardQueue } = await import('#services/ai/card_queue')
    const analysis = await this.app.container.make(AnalysisQueue)
    const cards = await this.app.container.make(CardQueue)
    await analysis.resume()
    await cards.resume()
  }
}
