import { inject } from '@adonisjs/core'
import { getLanguageAdapter, type LanguageCode } from '@prosa/shared'
import Note from '#models/note'
import ReviewCard from '#models/review_card'
import UserLanguageSetting from '#models/user_language_setting'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import {
  FSRS_STATE_LEARNING,
  FSRS_STATE_NEW,
  FSRS_STATE_RELEARNING,
} from '#services/review/review_engine'
import { siblingQueue, type SiblingCard, type SiblingNote } from '#services/study/sibling_rules'

/** Por que o card está na fila. */
export type QueueReason = 'due' | 'new' | 'later'

export interface QueueItem {
  reason: QueueReason
  card: ReviewCard
}

export interface DailyQueue {
  language: LanguageCode
  /** Frases novas por dia. */
  newPerDay: number
  /** Frases novas que ainda cabem hoje. */
  newRemaining: number
  items: QueueItem[]
}

/**
 * Fila do dia de um usuário em um idioma, com os cards das frases, nesta
 * ordem:
 * 1. vencidos, do mais atrasado para o menos;
 * 2. novos: os das frases já começadas e os das frases novas que cabem no
 *    limite do dia. O limite conta FRASES (notas), não cards: uma frase
 *    começa na primeira resposta a um card dela;
 * 3. cards em aprendizagem que voltam ainda hoje, como o que acabou de
 *    levar "nao_lembrei": é assim que ele reaparece na mesma sessão.
 *
 * Ficam de fora os cards da nota arquivada e os do sentido arquivado ou
 * sabido ("já sei"). A revisão não tem limite. O "hoje" é o dia de estudo
 * do Clock.
 *
 * Por fim, as regras dos irmãos (`sibling_rules.ts`): um card de cada frase
 * por dia (fora o que voltou por erro) e os cards da frase liberados aos
 * poucos: traduzir e uma mudança primeiro, criar por último.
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
      ReviewCard.ownedBy(user)
        .where('review_cards.language', language)
        .join('notes', 'notes.id', 'review_cards.note_id')
        .join('cards', 'cards.id', 'notes.card_id')
        // nota arquivada, ou sentido arquivado ou sabido, sai da fila; o histórico fica
        .whereNull('notes.archived_at')
        .whereNull('cards.archived_at')
        .whereNull('cards.known_at')
        .select('review_cards.*')

    const due = await cards()
      .whereNot('review_cards.state', FSRS_STATE_NEW)
      .where('review_cards.due', '<=', now)
      .orderBy('review_cards.due', 'asc')
      .orderBy('review_cards.id', 'asc')

    const newPerDay = await this.newPerDay(user, language)
    const [startedToday] = await Note.ownedBy(user)
      .where('language', language)
      .where('started_at', '>=', day.start)
      .where('started_at', '<', day.end)
      .count('* as total')
    const newRemaining = Math.max(0, newPerDay - Number(startedToday.$extras.total))

    // as frases novas que cabem hoje: as mais antigas, que tenham card para estudar
    const freshNotes =
      newRemaining > 0
        ? await Note.ownedBy(user)
            .where('notes.language', language)
            .whereNull('notes.started_at')
            .whereNull('notes.archived_at')
            // a frase esperando a IA ainda não tem o traduzir, que é por onde ela começa
            .whereNot('notes.status', 'gerando')
            .whereHas('card', (card) => card.whereNull('archived_at').whereNull('known_at'))
            .whereHas('reviewCards', (card) => card.where('state', FSRS_STATE_NEW))
            .orderBy('notes.created_at', 'asc')
            .orderBy('notes.id', 'asc')
            .limit(newRemaining)
            .select('notes.id')
        : []
    const freshIds = freshNotes.map((note) => note.id)

    const fresh = await cards()
      .where('review_cards.state', FSRS_STATE_NEW)
      .where((query) => {
        query.whereNotNull('notes.started_at')
        if (freshIds.length > 0) query.orWhereIn('notes.id', freshIds)
      })
      .orderByRaw('notes.started_at asc nulls last')
      .orderBy('notes.created_at', 'asc')
      .orderBy('notes.id', 'asc')
      .orderBy('review_cards.position', 'asc')

    const later = await cards()
      .whereIn('review_cards.state', [FSRS_STATE_LEARNING, FSRS_STATE_RELEARNING])
      .where('review_cards.due', '>', now)
      .where('review_cards.due', '<', day.end)
      .orderBy('review_cards.due', 'asc')
      .orderBy('review_cards.id', 'asc')

    const items: QueueItem[] = [
      ...due.map((card) => ({ reason: 'due' as const, card })),
      ...fresh.map((card) => ({ reason: 'new' as const, card })),
      ...later.map((card) => ({ reason: 'later' as const, card })),
    ]
    const notes = await this.siblings(
      user,
      items.map((item) => item.card.noteId)
    )

    return {
      language,
      newPerDay,
      newRemaining,
      items: siblingQueue(
        items.map((item) => ({ item, card: siblingOf(item.card) })),
        notes,
        day
      ).map(({ item }) => item),
    }
  }

  /** Todos os cards de cada frase da fila, inclusive os que não vencem hoje. */
  private async siblings(user: Owner, noteIds: number[]) {
    const result = new Map<number, SiblingNote>()
    const ids = [...new Set(noteIds)]
    if (ids.length === 0) return result

    const notes = await Note.ownedBy(user).whereIn('notes.id', ids).preload('reviewCards')
    for (const note of notes) {
      result.set(note.id, {
        generating: note.status === 'gerando',
        cards: note.reviewCards.map(siblingOf),
      })
    }
    return result
  }
}

function siblingOf(card: ReviewCard): SiblingCard {
  return {
    id: card.id,
    noteId: card.noteId,
    kind: card.kind,
    position: card.position,
    state: card.state,
    stability: card.stability,
    lastReview: card.lastReview ? card.lastReview.toJSDate() : null,
  }
}
