import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import aiConfig from '#config/ai'
import type { Owner } from '#models/mixins/owned_by_user'

/**
 * A fila da criação dos cards da frase, como a da análise de sentidos: sem
 * Redis nem pacote, a tabela `notes` é a fila (status `gerando`), e este
 * agendador roda dentro do processo da API.
 *
 * - `schedule`: espera um pouco (batchDelayMs) para juntar as notas do
 *   usuário e faz uma chamada por lote;
 * - as notas de um usuário são feitas uma rodada por vez;
 * - `resume`: ao subir a API, retoma o que ficou `gerando`.
 *
 * Nos testes fica desligada (aiConfig.cards.queueEnabled): eles chamam
 * CardGenerationService.generatePending direto.
 */
export default class CardQueue {
  private static timers = new Map<number, ReturnType<typeof setTimeout>>()
  private static running = new Map<number, Promise<void>>()

  schedule(user: Owner) {
    if (!aiConfig.cards.queueEnabled) return

    clearTimeout(CardQueue.timers.get(user.id))
    CardQueue.timers.set(
      user.id,
      setTimeout(() => {
        CardQueue.timers.delete(user.id)
        void this.run(user.id)
      }, aiConfig.cards.batchDelayMs)
    )
  }

  /** Cria os cards das notas pendentes do usuário, depois da rodada que já está em curso. */
  run(userId: number): Promise<void> {
    const previous = CardQueue.running.get(userId) ?? Promise.resolve()
    const next = previous
      .then(async () => {
        // import tardio: a geração depende das notas, que dependem do serviço de ocorrências
        const { default: CardGenerationService } =
          await import('#services/ai/card_generation_service')
        const service = await app.container.make(CardGenerationService)
        await service.generatePending({ id: userId })
      })
      .catch((error) => {
        logger.error({ err: error, userId }, 'falha ao criar os cards da frase')
      })
      .finally(() => {
        if (CardQueue.running.get(userId) === next) CardQueue.running.delete(userId)
      })
    CardQueue.running.set(userId, next)
    return next
  }

  /** Ao subir a API: as notas que ficaram `gerando` (a API caiu no meio) voltam para a fila. */
  async resume() {
    if (!aiConfig.cards.queueEnabled) return
    const pending: { user_id: number }[] = await db
      .from('notes')
      .where('status', 'gerando')
      .distinct('user_id')
    for (const row of pending) void this.run(row.user_id)
  }
}
