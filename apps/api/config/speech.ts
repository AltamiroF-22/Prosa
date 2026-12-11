import env from '#start/env'

/**
 * Transcrição da resposta falada (VUL-38). Fica fora do core: o motor de
 * revisão só vê o texto. O provedor saiu do teste da VUL-26: o Scribe v2
 * da ElevenLabs entende o sotaque brasileiro e aceita o webm do navegador.
 */
const speechConfig = {
  /** Limites da chave do app, em segundos de áudio. A chave do próprio usuário não tem limite aqui. */
  userDailySeconds: env.get('STT_USER_DAILY_SECONDS') ?? 900,
  monthlySeconds: env.get('STT_MONTHLY_SECONDS') ?? 36_000,

  elevenlabs: {
    /** A mesma chave de reserva da voz. */
    appKey: env.get('ELEVENLABS_API_KEY')?.release() || null,
    model: 'scribe_v2',
    usdPerMinute: env.get('ELEVENLABS_STT_USD_PER_MINUTE') ?? 0.0037,
  },
}

export default speechConfig
