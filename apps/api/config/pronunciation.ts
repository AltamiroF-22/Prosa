import env from '#start/env'

/**
 * A nota de pronúncia (VUL-40). Fica fora do core: é só retorno para a
 * pessoa e nunca muda a data do card. O provedor saiu do teste da VUL-26
 * (scripts/vul-26-stt/RESULTADOS.md): o Azure Pronunciation Assessment dá a
 * nota de cada palavra e de cada som contra o texto, sem reprovar o sotaque.
 */
const pronunciationConfig = {
  /**
   * Limites da chave do app, em segundos de áudio avaliado. O plano grátis
   * (F0) do Azure dá 5 h (18.000 s) por mês: o teto fica abaixo.
   */
  userDailySeconds: env.get('PRONUNCIATION_USER_DAILY_SECONDS') ?? 600,
  monthlySeconds: env.get('PRONUNCIATION_MONTHLY_SECONDS') ?? 16_000,

  azure: {
    /** Sem chave ou sem região, o Azure fica de fora. */
    appKey: (env.get('AZURE_SPEECH_REGION') && env.get('AZURE_SPEECH_KEY')?.release()) || null,
    region: env.get('AZURE_SPEECH_REGION') || null,
    /** ~US$ 1 por hora no plano pago (S0); só para o registro. */
    usdPerMinute: env.get('AZURE_PRONUNCIATION_USD_PER_MINUTE') ?? 0.0167,
  },
}

export default pronunciationConfig
