import { inject } from '@adonisjs/core'
import { DateTime } from 'luxon'
import { TIPS, type Tip, type TipsView } from '@prosa/shared'
import UserTip from '#models/user_tip'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'

/**
 * As dicas dos primeiros passos (VUL-51): quais a pessoa já viu ou pulou.
 * Cada dica aparece uma vez só por pessoa, em qualquer aparelho: o que se
 * dispensa não volta.
 */
@inject()
export default class TipService {
  constructor(private clock: Clock) {}

  async show(user: Owner): Promise<TipsView> {
    const rows = await UserTip.ownedBy(user)
    const seen = new Set(rows.map((row) => row.tip))
    // na ordem das dicas, não na de quando foram vistas
    return { seen: TIPS.filter((tip) => seen.has(tip)) }
  }

  /** Dá as dicas por vistas. Repetir não muda nada (nem a data da primeira vez). */
  async dismiss(user: Owner, tips: Tip[]): Promise<TipsView> {
    const now = DateTime.fromJSDate(this.clock.now())
    const current = await this.show(user)
    const seen = new Set(current.seen)
    for (const tip of new Set(tips)) {
      if (seen.has(tip)) continue
      await UserTip.updateOrCreate(
        { userId: user.id, tip },
        { seenAt: now, createdAt: now, updatedAt: now }
      )
    }
    return this.show(user)
  }
}
