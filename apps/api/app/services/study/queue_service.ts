import { inject } from '@adonisjs/core'
import { getLanguageAdapter, type LanguageCode } from '@prosa/shared'
import Card from '#models/card'
import Attempt from '#models/attempt'
import UserLanguageSetting from '#models/user_language_setting'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import {
  FSRS_STATE_LEARNING,
  FSRS_STATE_NEW,
  FSRS_STATE_RELEARNING,
} from '#services/review/review_engine'

/** Por que o card está na fila. */
export type QueueReason = 'due' | 'new' | 'later'

export interface QueueItem {
  reason: QueueReason
  card: Card
}

export interface DailyQueue {
  language: LanguageCode
  newPerDay: number
  /** Novas que ainda cabem hoje. */
  newRemaining: number
  items: QueueItem[]
}

/**
 * Fila do dia de um usuário em um idioma, nesta ordem:
 * 1. vencidos, do mais atrasado para o menos;
 * 2. novos, até o limite de novas do dia (menos as já começadas hoje);
 * 3. cards em aprendizagem que voltam ainda hoje, como o que acabou de
 *    levar "nao_lembrei": é assim que ele reaparece na mesma sessão.
 *
 * A revisão não tem limite. O "hoje" é o dia de estudo do Clock.
 */
@inject()
export default class QueueService {
  constructor(private clock: Clock) {}

  async newPerDay(user: Owner, language: LanguageCode): Promise<number> {
    const setting = await UserLanguageSetting.ownedBy(user).where('language', language).first()
    return setting?.newPerDay ?? getLanguageAdapter(language).defaultNewPerDay
  }

  async today(user: Owner, language: LanguageCode): Promise<DailyQueue> {
    const now = this.clock.now()
    const day = this.clock.studyDay(now)

    const cards = () =>
      Card.ownedBy(user)
        .where('cards.language', language)
        // card arquivado ou sabido ("já sei" no sentido) sai da fila; o histórico fica
        .whereNull('cards.archived_at')
        .whereNull('cards.known_at')
        .preload('lexeme', (lexeme) =>
          lexeme
            .preload('readings', (readings) => readings.orderBy('is_primary', 'desc').orderBy('id'))
            .preload('glosses', (glosses) => glosses.orderBy('id'))
        )

    const due = await cards()
      .whereNot('state', FSRS_STATE_NEW)
      .where('due', '<=', now)
      .orderBy('due', 'asc')
      .orderBy('id', 'asc')

    const newPerDay = await this.newPerDay(user, language)
    // Uma tentativa com state_before = novo marca o card que começou naquele dia
    const [startedToday] = await Attempt.ownedBy(user)
      .where('language', language)
      .where('state_before', FSRS_STATE_NEW)
      .where('created_at', '>=', day.start)
      .where('created_at', '<', day.end)
      .count('* as total')
    const newRemaining = Math.max(0, newPerDay - Number(startedToday.$extras.total))

    const fresh =
      newRemaining > 0
        ? await cards()
            .where('state', FSRS_STATE_NEW)
            .orderBy('created_at', 'asc')
            .orderBy('id', 'asc')
            .limit(newRemaining)
        : []

    const later = await cards()
      .whereIn('state', [FSRS_STATE_LEARNING, FSRS_STATE_RELEARNING])
      .where('due', '>', now)
      .where('due', '<', day.end)
      .orderBy('due', 'asc')
      .orderBy('id', 'asc')

    return {
      language,
      newPerDay,
      newRemaining,
      items: [
        ...due.map((card) => ({ reason: 'due' as const, card })),
        ...fresh.map((card) => ({ reason: 'new' as const, card })),
        ...later.map((card) => ({ reason: 'later' as const, card })),
      ],
    }
  }
}
