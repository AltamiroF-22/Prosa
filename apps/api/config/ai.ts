import env from '#start/env'
import app from '@adonisjs/core/services/app'

/**
 * IA fora do core: a análise do sentido das marcas do leitor, a criação dos
 * cards da frase e as traduções do leitor.
 * O motor de revisão não sabe que ela existe, e ela nunca decide data nem
 * qual card a pessoa estuda.
 */
const aiConfig = {
  /**
   * Claude. A chave do app (.env) é a reserva de quem não trouxe a sua
   * (tela Configurações). Sem chave do app nem do usuário, nada chama a IA.
   */
  anthropic: {
    appKey: env.get('ANTHROPIC_API_KEY')?.release() || null,
    model: env.get('AI_MODEL') || 'claude-sonnet-5-5',
    effort: env.get('AI_EFFORT') ?? ('medium' as const),
    usdPerMTokInput: env.get('AI_USD_PER_MTOK_INPUT') ?? 2,
    usdPerMTokOutput: env.get('AI_USD_PER_MTOK_OUTPUT') ?? 10,
  },

  /**
   * ChatGPT. gpt-6.2-sol é o modelo que a OpenAI recomenda para equilibrar
   * qualidade e custo, com saída estruturada (json_schema estrito).
   */
  openai: {
    appKey: env.get('OPENAI_API_KEY')?.release() || null,
    model: env.get('OPENAI_MODEL') || 'gpt-6.2-sol',
    effort: env.get('OPENAI_EFFORT') ?? ('medium' as const),
    usdPerMTokInput: env.get('OPENAI_USD_PER_MTOK_INPUT') ?? 2,
    usdPerMTokOutput: env.get('OPENAI_USD_PER_MTOK_OUTPUT') ?? 10,
  },

  /**
   * Limites de gasto, em dólar: por usuário no dia de estudo e do app no
   * mês. Valem só para as chaves do app; a chave do usuário não tem limite.
   */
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

  cards: {
    /** Notas (frases) por chamada na criação dos cards da frase. */
    maxNotesPerCall: 5,
    /** Espera para juntar as notas novas do usuário num lote só. */
    batchDelayMs: 1500,
    /** A fila roda dentro do processo da API; nos testes fica desligada. */
    queueEnabled: !app.inTest,
  },
}

export default aiConfig
