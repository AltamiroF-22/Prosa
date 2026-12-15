import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import type { AudioErrorCode, AudioUnavailable } from '@prosa/shared'

const MESSAGES: Record<AudioErrorCode, string> = {
  sem_credito: 'A cota da nota de pronúncia acabou por agora.',
  limite_provedor:
    'O provedor da nota de pronúncia está recebendo pedidos demais. Tente daqui a pouco.',
  provedor_fora: 'O provedor da nota de pronúncia não respondeu agora.',
  nao_configurado: 'Não há nota de pronúncia configurada.',
  chave_invalida: 'O provedor da nota de pronúncia recusou a chave do app.',
  limite_usuario: 'Você chegou ao limite de notas de pronúncia de hoje.',
  teto_mensal: 'O app chegou ao teto de notas de pronúncia deste mês.',
}

/** Limites: 429. O resto (provedor, cota, configuração): 503. */
const TOO_MANY: readonly AudioErrorCode[] = ['limite_usuario', 'teto_mensal', 'limite_provedor']

/**
 * Não deu para dar a nota de pronúncia. O corpo é o do áudio gerado
 * (AudioUnavailable): o front só avisa, e a revisão segue sem a nota.
 */
export default class PronunciationUnavailableException extends Exception {
  constructor(
    readonly reason: AudioErrorCode,
    readonly attempts: AudioUnavailable['attempts'] = []
  ) {
    super(MESSAGES[reason], {
      code: `E_PRONUNCIATION_${reason.toUpperCase()}`,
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
