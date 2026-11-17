import db from '@adonisjs/lucid/services/db'
import type { HttpContext } from '@adonisjs/core/http'

export default class HealthController {
  /**
   * A API só está saudável se consegue falar com o banco.
   */
  async show({ response }: HttpContext) {
    try {
      await db.rawQuery('select 1')
      return { status: 'ok' }
    } catch {
      return response.serviceUnavailable({ status: 'error' })
    }
  }
}
