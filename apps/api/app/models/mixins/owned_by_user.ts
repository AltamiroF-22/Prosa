import type { BaseModel } from '@adonisjs/lucid/orm'
import type { LucidModel, ModelAdapterOptions } from '@adonisjs/lucid/types/model'
import type { NormalizeConstructor } from '@adonisjs/core/types/helpers'

export interface Owner {
  id: number
}

/**
 * O único lugar onde dado de estudo é filtrado por usuário.
 *
 * Todo model com `user_id` (cards, tentativas, configurações…) é composto
 * com este mixin, e toda leitura de dado de estudo começa por
 * `Model.ownedBy(user)`. Controllers não montam query: chamam um serviço,
 * e o serviço parte daqui. Assim nenhuma consulta esquece o filtro.
 */
export function ownedByUser<Model extends NormalizeConstructor<typeof BaseModel>>(
  superclass: Model
) {
  class OwnedByUser extends superclass {
    static ownedBy<T extends LucidModel>(this: T, owner: Owner, options?: ModelAdapterOptions) {
      return this.query(options).where(`${this.table}.user_id`, owner.id)
    }
  }

  return OwnedByUser
}
