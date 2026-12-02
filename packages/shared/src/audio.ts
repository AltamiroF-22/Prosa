import type { LanguageAdapter } from './language/adapter.js'

/**
 * Áudio gerado no servidor (GET /audio) e a chave de voz de cada usuário
 * (tela Configurações). A API e o front usam os mesmos tipos.
 */

/** Voz feminina (`f`) ou masculina (`m`), nativa do idioma. */
export const AUDIO_VOICES = ['f', 'm'] as const
export type AudioVoice = (typeof AUDIO_VOICES)[number]

/** Velocidade da opção "lenta" (ditado), sobre o arquivo e sobre a voz do navegador. */
export const AUDIO_SLOW_RATE = 0.75

/**
 * Por que o servidor não devolveu áudio:
 * - `sem_credito`: a chave do provedor está sem crédito;
 * - `limite_provedor`: o provedor recusou por excesso de pedidos;
 * - `provedor_fora`: o provedor não respondeu ou deu erro;
 * - `nao_configurado`: não há chave (nem do usuário, nem do app) ou voz para o idioma;
 * - `chave_invalida`: o provedor recusou a chave;
 * - `limite_usuario`: o usuário passou do limite de caracteres do dia (chave do app);
 * - `teto_mensal`: o app passou do teto de caracteres do mês (chave do app).
 */
export const AUDIO_ERROR_CODES = [
  'sem_credito',
  'limite_provedor',
  'provedor_fora',
  'nao_configurado',
  'chave_invalida',
  'limite_usuario',
  'teto_mensal',
] as const
export type AudioErrorCode = (typeof AUDIO_ERROR_CODES)[number]

/** GET /audio: o link do arquivo (assinado, expira). */
export interface AudioClipView {
  url: string
  /** true quando o arquivo já existia: nada foi gerado nem gasto. */
  cached: boolean
  provider: string
}

/** Corpo do erro de GET /audio (429 ou 503). */
export interface AudioUnavailable {
  code: AudioErrorCode
  message: string
  /** Cada tentativa que falhou, na ordem. */
  attempts: { provider: string; code: AudioErrorCode }[]
}

/** GET /audio/settings: a chave do usuário (nunca inteira) e o gasto do dia. */
export interface AudioSettingsView {
  elevenlabs: {
    hasKey: boolean
    /** Os 4 últimos caracteres, para reconhecer a chave. */
    last4: string | null
    updatedAt: string | null
  }
  /** O app tem chave de reserva no servidor. */
  appKeyAvailable: boolean
  /** Caracteres gerados hoje com a chave do app, e o limite do dia. */
  appKeyUsedToday: number
  appKeyDailyLimit: number
  /** Maior texto aceito por pedido. */
  maxTextChars: number
}

/**
 * Corta um texto em pedaços de até `maxChars` para tocar em sequência:
 * junta frases inteiras (Intl.Segmenter no locale do adapter) e só quebra
 * uma frase maior que o limite, de preferência num espaço. Os pedaços
 * saem sem espaços nas pontas e nunca vazios.
 */
export function splitForSpeech(
  adapter: Pick<LanguageAdapter, 'locale'>,
  text: string,
  maxChars: number
): string[] {
  const segmenter = new Intl.Segmenter(adapter.locale, { granularity: 'sentence' })
  const chunks: string[] = []
  let current = ''

  const flush = () => {
    const trimmed = current.trim()
    if (trimmed) chunks.push(trimmed)
    current = ''
  }

  for (const { segment } of segmenter.segment(text)) {
    if ((current + segment).trim().length <= maxChars) {
      current += segment
      continue
    }
    flush()
    let rest = segment.trim()
    while (rest.length > maxChars) {
      const space = rest.lastIndexOf(' ', maxChars)
      const cut = space > maxChars / 2 ? space : maxChars
      chunks.push(rest.slice(0, cut).trim())
      rest = rest.slice(cut).trim()
    }
    current = rest
  }
  flush()
  return chunks
}
