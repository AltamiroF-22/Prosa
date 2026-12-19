import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import type { TranslationErrorCode, TranslationUnavailable } from '@prosa/shared'

const MESSAGES: Record<TranslationErrorCode, string> = {
  nao_configurado: 'Não há IA configurada para escrever. Cadastre uma chave em Configurações.',
  limite_usuario:
    'Você chegou ao limite de uso da IA de hoje. Com a sua chave em Configurações, não há limite.',
  teto_mensal:
    'O app chegou ao teto de uso da IA deste mês. Com a sua chave em Configurações, não há limite.',
  indisponivel:
    'A IA não conseguiu escrever um texto no seu nível agora. Tente de novo ou escolha outro tema.',
}

/** Limites: 429. O resto: 503. */
const TOO_MANY: readonly TranslationErrorCode[] = ['limite_usuario', 'teto_mensal']

/**
 * Não deu para escrever o texto no nível da pessoa (VUL-50). O corpo diz por
 * quê (o mesmo formato das traduções do leitor); colar continua valendo.
 */
export default class TextWritingUnavailableException extends Exception {
  constructor(readonly reason: TranslationErrorCode) {
    super(MESSAGES[reason], {
      code: `E_TEXT_WRITING_${reason.toUpperCase()}`,
      status: TOO_MANY.includes(reason) ? 429 : 503,
    })
  }

  async handle(error: this, ctx: HttpContext) {
    const body: TranslationUnavailable = { code: error.reason, message: error.message }
    ctx.response.status(error.status).send(body)
  }
}
