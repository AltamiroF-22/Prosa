import { UserTipSchema } from '#database/schema'
import { compose } from '@adonisjs/core/helpers'
import type { Tip } from '@prosa/shared'
import { ownedByUser } from '#models/mixins/owned_by_user'

/** Uma dica dos primeiros passos que a pessoa já viu ou pulou (VUL-51). Ver TipService. */
export default class UserTip extends compose(UserTipSchema, ownedByUser) {
  declare tip: Tip
}
