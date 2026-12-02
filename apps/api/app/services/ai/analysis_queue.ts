import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import aiConfig from '#config/ai'
import type { Owner } from '#models/mixins/owned_by_user'

/**
 * A fila da análise de sentidos. Não usa Redis nem pacote de fila: a
 * própria tabela `occurrences` é a fila (status `analisando`), e este
 * agendador roda dentro do processo da API.
 *
 * - `schedule`: espera um pouco (batchDelayMs) para juntar as marcas do
 *   mesmo texto e faz uma chamada por lote;
 * - um texto é analisado por vez (as chamadas não se sobrepõem);
 * - `resume`: ao subir a API, retoma o que ficou `analisando`.
 *
 * Nos testes fica desligada (aiConfig.senses.queueEnabled): eles chamam
 * SenseAnalysisService.analyzeText direto.
 */
export default class AnalysisQueue {
  private static timers = new Map<number, ReturnType<typeof setTimeout>>()
  private static running = new Map<number, Promise<void>>()

  schedule(user: Owner, textId: number) {
    if (!aiConfig.senses.queueEnabled) return

    clearTimeout(AnalysisQueue.timers.get(textId))
    AnalysisQueue.timers.set(
      textId,
      setTimeout(() => {
        AnalysisQueue.timers.delete(textId)
        void this.run(user.id, textId)
      }, aiConfig.senses.batchDelayMs)
    )
  }

  /** Analisa o que está pendente no texto, depois do que já está rodando nele. */
  run(userId: number, textId: number): Promise<void> {
    const previous = AnalysisQueue.running.get(textId) ?? Promise.resolve()
    const next = previous
      .then(async () => {
        // import tardio: o serviço de análise depende do de ocorrências, que depende deste
        const { default: SenseAnalysisService } =
          await import('#services/ai/sense_analysis_service')
        const service = await app.container.make(SenseAnalysisService)
        await service.analyzeText({ id: userId }, textId)
      })
      .catch((error) => {
        logger.error({ err: error, textId }, 'falha na análise de sentidos')
      })
      .finally(() => {
        if (AnalysisQueue.running.get(textId) === next) AnalysisQueue.running.delete(textId)
      })
    AnalysisQueue.running.set(textId, next)
    return next
  }

  /** Ao subir a API: as marcas que ficaram `analisando` (a API caiu no meio) voltam para a fila. */
  async resume() {
    if (!aiConfig.senses.queueEnabled) return
    const pending: { user_id: number; text_id: number }[] = await db
      .from('occurrences')
      .where('status', 'analisando')
      .distinct('user_id', 'text_id')
    for (const row of pending) void this.run(row.user_id, row.text_id)
  }
}
