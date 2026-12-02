import env from '#start/env'
import app from '@adonisjs/core/services/app'

/**
 * IA fora do core: hoje, só a análise do sentido das marcas do leitor.
 * O motor de revisão não sabe que ela existe, e ela nunca decide data nem
 * degrau.
 */
const aiConfig = {
  anthropic: {
    /** Chave do app (.env). Sem ela, nada chama a IA. */
    apiKey: env.get('ANTHROPIC_API_KEY')?.release() || null,
    model: env.get('AI_MODEL') || 'claude-sonnet-5-5',
    effort: env.get('AI_EFFORT') ?? ('medium' as const),
    usdPerMTokInput: env.get('AI_USD_PER_MTOK_INPUT') ?? 2,
    usdPerMTokOutput: env.get('AI_USD_PER_MTOK_OUTPUT') ?? 10,
  },

  /** Limites de gasto, em dólar: por usuário no dia de estudo e do app no mês. */
  userDailyUsd: env.get('AI_USER_DAILY_USD') ?? 0.5,
  monthlyUsd: env.get('AI_MONTHLY_USD') ?? 10,

  senses: {
    /** Marcas por chamada: um texto com mais marcas pendentes vira mais de um lote. */
    maxMarksPerCall: 20,
    /** Sentidos candidatos por marca enviados à IA (os mais comuns primeiro). */
    maxCandidates: 40,
    /** Espera para juntar as marcas de um texto num lote só. */
    batchDelayMs: 1500,
    /** A fila roda dentro do processo da API; nos testes fica desligada. */
    queueEnabled: !app.inTest,
  },
}

export default aiConfig
