import env from '#start/env'
import type { LanguageCode } from '@prosa/shared'

/** Vozes padrão do app por idioma, na ordem: se a primeira não serve com a chave, tenta a próxima. */
export type VoiceTable = Record<LanguageCode, readonly string[]>

/**
 * Áudio gerado no servidor. Fica fora do core: o motor de revisão não
 * sabe que ele existe.
 */
const audioConfig = {
  /**
   * Maior texto aceito num pedido. É também o maior pedaço do "Ouvir tudo":
   * um parágrafo maior que isso é cortado em frases.
   */
  maxTextChars: env.get('TTS_MAX_TEXT_CHARS') ?? 1000,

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
     * A voz padrão, para quem ainda não escolheu a sua em Configurações.
     * Cada usuário escolhe a voz de cada idioma entre as da conta da chave
     * em uso (a dele ou a do app); ver VoiceChoiceService.
     *
     * Sarah (EXAVITQu4vr4xnSDxMaL) é uma voz padrão da ElevenLabs, que toda
     * conta tem, verificada pela ElevenLabs em inglês e em mandarim.
     */
    voices: {
      en: ['EXAVITQu4vr4xnSDxMaL'],
      zh: ['EXAVITQu4vr4xnSDxMaL'],
    } satisfies VoiceTable as VoiceTable,
  },
}

export default audioConfig
