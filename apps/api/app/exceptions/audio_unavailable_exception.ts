import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import type { AudioErrorCode, AudioUnavailable } from '@prosa/shared'

const MESSAGES: Record<AudioErrorCode, string> = {
  sem_credito: 'A chave de voz está sem crédito.',
  limite_provedor: 'O provedor de voz está recebendo pedidos demais. Tente daqui a pouco.',
  provedor_fora: 'O provedor de voz não respondeu.',
  nao_configurado: 'Não há voz gerada configurada para este idioma.',
  chave_invalida: 'O provedor de voz recusou a chave.',
  limite_usuario: 'Você chegou ao limite de áudio gerado de hoje.',
  teto_mensal: 'O app chegou ao teto de áudio gerado deste mês.',
}

/** Limites: 429. O resto (provedor, crédito, configuração): 503. */
const TOO_MANY: readonly AudioErrorCode[] = ['limite_usuario', 'teto_mensal', 'limite_provedor']

/**
 * Não deu para devolver áudio gerado. O corpo diz por quê, e o front
 * passa para o próximo da ordem (a voz do navegador).
 */
export default class AudioUnavailableException extends Exception {
  constructor(
    readonly reason: AudioErrorCode,
    readonly attempts: AudioUnavailable['attempts'] = []
  ) {
    super(MESSAGES[reason], {
      code: `E_AUDIO_${reason.toUpperCase()}`,
      status: TOO_MANY.includes(reason) ? 429 : 503,
    })
  }

  async handle(error: this, ctx: HttpContext) {
    const body: AudioUnavailable = {
      code: error.reason,
      message: error.message,
      attempts: error.attempts,
    }
    ctx.response.status(error.status).send(body)
  }
}
