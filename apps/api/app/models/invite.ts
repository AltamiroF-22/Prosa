import { randomInt } from 'node:crypto'
import { InviteSchema } from '#database/schema'

/**
 * Sem 0/O e 1/I/L, para o código poder ser ditado ou copiado à mão.
 */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export default class Invite extends InviteSchema {
  /**
   * Código no formato XXXX-XXXX-XXXX.
   */
  static generateCode() {
    const group = () =>
      Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

    return [group(), group(), group()].join('-')
  }

  get isUsed() {
    return this.usedBy !== null
  }
}
