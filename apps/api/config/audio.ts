import env from '#start/env'
import type { AudioVoice, LanguageCode } from '@prosa/shared'

/** Vozes candidatas, na ordem: se a primeira não está disponível na conta, tenta a próxima. */
export type VoiceTable = Record<LanguageCode, Record<AudioVoice, readonly string[]>>

/**
 * Áudio gerado no servidor. Fica fora do core: o motor de revisão não
 * sabe que ele existe.
 */
const audioConfig = {
  /** Maior texto aceito num pedido (o leitor corta textos longos em frases). */
  maxTextChars: env.get('TTS_MAX_TEXT_CHARS') ?? 500,

  /** Limites da chave do app, em caracteres gerados. A chave do próprio usuário não tem limite aqui. */
  userDailyChars: env.get('TTS_USER_DAILY_CHARS') ?? 5000,
  monthlyChars: env.get('TTS_MONTHLY_CHARS') ?? 100_000,

  /** Validade do link assinado do arquivo. */
  urlExpiresIn: '1h',

  elevenlabs: {
    /** Chave do app, de reserva. */
    appKey: env.get('ELEVENLABS_API_KEY')?.release() || null,
    model: 'eleven_multilingual_v2',
    usdPer1kChars: env.get('ELEVENLABS_USD_PER_1K_CHARS') ?? 0.08,

    /**
     * Uma voz feminina e uma masculina por idioma, nativas (no mandarim, o
     * padrão da China continental). As da biblioteca vêm primeiro; a
     * biblioteca não está disponível pela API no plano gratuito, então
     * cada lista pode terminar numa voz padrão, que toda conta tem.
     *
     * Para ver as opções: node ace audio:voices --language=zh
     * (ainda não escolhidas: sem voz, o idioma responde "nao_configurado")
     */
    voices: {
      en: { f: [], m: [] },
      zh: { f: [], m: [] },
    } satisfies VoiceTable as VoiceTable,
  },
}

export default audioConfig
