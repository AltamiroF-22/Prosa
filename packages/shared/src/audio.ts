import type { LanguageAdapter, LanguageCode } from './language/adapter.js'

/**
 * Áudio gerado no servidor (GET /audio), a chave de voz e a voz que cada
 * usuário escolhe por idioma (tela Configurações). A API e o front usam os
 * mesmos tipos.
 */

/** Uma voz de um provedor: pedir o áudio com ela (a amostra em Configurações). */
export interface VoiceRef {
  provider: string
  voiceId: string
}

/**
 * Quanto a voz combina com o idioma:
 * - `nativa`: o idioma da voz é este;
 * - `verificada`: o provedor conferiu a voz neste idioma, mas ela é de outro;
 * - `outra`: fala o idioma pelo modelo multilíngue, com sotaque de fora.
 */
export const VOICE_FITS = ['nativa', 'verificada', 'outra'] as const
export type VoiceFit = (typeof VOICE_FITS)[number]

/** Uma voz que a chave pode usar. */
export interface VoiceOption {
  id: string
  name: string
  /** Como o provedor descreve: female, male, neutral… */
  gender: string | null
  accent: string | null
  fit: VoiceFit
}

/** GET /audio/voices?language=: as vozes para escolher e a escolhida. */
export interface AudioVoicesView {
  language: LanguageCode
  /** O provedor da lista (o primeiro da ordem). Null: nenhum provedor no servidor. */
  provider: string | null
  /** De quem é a conta que deu a lista: a chave do usuário ou a do app. */
  keyOwner: 'user' | 'app' | null
  /** As vozes da conta, as nativas primeiro. */
  voices: VoiceOption[]
  /** A voz que o usuário escolheu. Null: vale a padrão do app. */
  selected: { id: string; name: string } | null
  /** A voz padrão do app para o idioma. */
  defaultVoiceId: string | null
  /** Por que a lista veio vazia (sem chave, chave recusada, provedor fora). */
  error: AudioErrorCode | null
}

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

/** Uma chave que o usuário trouxe (voz ou IA), como a tela vê: nunca inteira. */
export interface ProviderKeyView {
  hasKey: boolean
  /** Os 4 últimos caracteres, para reconhecer a chave. */
  last4: string | null
  updatedAt: string | null
}

/** GET /audio/settings: a chave do usuário (nunca inteira) e o gasto do dia. */
export interface AudioSettingsView {
  elevenlabs: ProviderKeyView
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
