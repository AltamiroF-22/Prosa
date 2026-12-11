import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import type { AudioErrorCode, AudioUnavailable } from '@prosa/shared'

const MESSAGES: Record<AudioErrorCode, string> = {
  sem_credito: 'A chave da transcrição está sem crédito. Responda escrevendo.',
  limite_provedor: 'O provedor da transcrição está recebendo pedidos demais. Tente daqui a pouco.',
  provedor_fora: 'O provedor da transcrição não respondeu. Tente de novo ou responda escrevendo.',
  nao_configurado: 'Não há transcrição configurada. Responda escrevendo.',
  chave_invalida: 'O provedor da transcrição recusou a chave. Confira em Configurações.',
  limite_usuario: 'Você chegou ao limite de fala transcrita de hoje. Responda escrevendo.',
  teto_mensal: 'O app chegou ao teto de fala transcrita deste mês. Responda escrevendo.',
}

/** Limites: 429. O resto (provedor, crédito, configuração): 503. */
const TOO_MANY: readonly AudioErrorCode[] = ['limite_usuario', 'teto_mensal', 'limite_provedor']

/**
 * Não deu para transcrever. O corpo é o mesmo do áudio gerado
 * (AudioUnavailable): o front diz por quê e volta para a resposta escrita.
 */
export default class TranscriptionUnavailableException extends Exception {
  constructor(
    readonly reason: AudioErrorCode,
    readonly attempts: AudioUnavailable['attempts'] = []
  ) {
    super(MESSAGES[reason], {
      code: `E_TRANSCRIPTION_${reason.toUpperCase()}`,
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
