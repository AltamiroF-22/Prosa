import { SenseSchema } from '#database/schema'
import type { ModelAdapterOptions } from '@adonisjs/lucid/types/model'
import type { LanguageCode } from '@prosa/shared'
import type { Owner } from '#models/mixins/owned_by_user'

export type SenseSource = 'cc-cedict' | 'oewn' | 'ia'

/** De onde veio o significado em português (VUL-45). */
export type GlossPtSource = 'ia' | 'admin'

/**
 * Um sentido de um lexema. Os do dicionário (owner_user_id nulo) são de
 * todos; os que a IA cria para um usuário são só dele até o admin promover.
 */
export default class Sense extends SenseSchema {
  declare language: LanguageCode
  declare source: SenseSource
  declare glossPtSource: GlossPtSource | null

  /**
   * O único lugar que decide quais sentidos um usuário enxerga: os do
   * dicionário e os dele (mesma regra de Lexeme.visibleTo).
   */
  static visibleTo(user: Owner, options?: ModelAdapterOptions) {
    return this.query(options).where((query) =>
      query.whereNull('senses.owner_user_id').orWhere('senses.owner_user_id', user.id)
    )
  }
}
