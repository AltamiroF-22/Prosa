import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import AiKeyService from '#services/ai/ai_key_service'
import { aiKeyValidator, aiProviderValidator } from '#validators/ai'

/** A IA do usuário (tela Configurações): qual ele usa e as chaves dele. */
@inject()
export default class AiController {
  constructor(private keys: AiKeyService) {}

  /** GET /ai/settings: a IA escolhida, as chaves (só os 4 últimos) e o gasto do dia. */
  async settings({ auth }: HttpContext) {
    return { data: await this.keys.settings(auth.getUserOrFail()) }
  }

  /** PUT /ai/provider: escolhe a IA. */
  async choose({ auth, request }: HttpContext) {
    const { provider } = await request.validateUsing(aiProviderValidator)
    return { data: await this.keys.choose(auth.getUserOrFail(), provider) }
  }

  /** PUT /ai/keys/:provider: confere a chave no provedor e guarda, cifrada. */
  async saveKey({ auth, params, request }: HttpContext) {
    const { apiKey } = await request.validateUsing(aiKeyValidator)
    return { data: await this.keys.saveKey(auth.getUserOrFail(), params.provider, apiKey) }
  }

  /** DELETE /ai/keys/:provider */
  async deleteKey({ auth, params }: HttpContext) {
    return { data: await this.keys.removeKey(auth.getUserOrFail(), params.provider) }
  }
}
