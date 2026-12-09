import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import type { TranslationErrorCode, TranslationUnavailable } from '@prosa/shared'

const MESSAGES: Record<TranslationErrorCode, string> = {
  nao_configurado: 'Não há IA configurada para corrigir. Cadastre uma chave em Configurações.',
  limite_usuario:
    'Você chegou ao limite de uso da IA de hoje. Com a sua chave em Configurações, não há limite.',
  teto_mensal:
    'O app chegou ao teto de uso da IA deste mês. Com a sua chave em Configurações, não há limite.',
  indisponivel: 'A IA não conseguiu corrigir agora. Compare com a referência e siga.',
}

/** Limites: 429. O resto: 503. */
const TOO_MANY: readonly TranslationErrorCode[] = ['limite_usuario', 'teto_mensal']

/**
 * Não deu para corrigir a resposta da revisão. O corpo diz por quê (o mesmo
 * formato das traduções do leitor); a revisão segue sem a correção.
 */
export default class CorrectionUnavailableException extends Exception {
  constructor(readonly reason: TranslationErrorCode) {
    super(MESSAGES[reason], {
      code: `E_CORRECTION_${reason.toUpperCase()}`,
      status: TOO_MANY.includes(reason) ? 429 : 503,
    })
  }

  async handle(error: this, ctx: HttpContext) {
    const body: TranslationUnavailable = { code: error.reason, message: error.message }
    ctx.response.status(error.status).send(body)
  }
}
