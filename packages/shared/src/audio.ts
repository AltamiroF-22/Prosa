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
 * Um pedaço do texto para falar (o "Ouvir tudo"), em caracteres do texto
 * inteiro: `text.slice(start, end)`, sem espaços nas pontas. `paragraph`
 * diz de que parágrafo ele é: os pedaços do mesmo parágrafo mandam os
 * vizinhos como contexto, para a voz não mudar o tom entre eles.
 */
export interface SpeechPiece {
  start: number
  end: number
  paragraph: number
}

/** Uma palavra falada: a posição no texto inteiro e o tempo no áudio do pedaço, em segundos. */
export interface SpokenWord {
  start: number
  end: number
  t0: number
  t1: number
}

/**
 * GET /audio/timed: o áudio de uma frase solta (a revisão) e o tempo de cada
 * palavra, com a posição no texto pedido sem os espaços das pontas.
 */
export interface TimedAudioView extends AudioClipView {
  words: SpokenWord[]
}

/** GET /texts/:id/audio/pieces: os pedaços do texto, sem gerar nada. */
export interface TextAudioPiecesView {
  textId: number
  pieces: SpeechPiece[]
}

/**
 * GET /texts/:id/audio/pieces/:n: o áudio de um pedaço e o tempo de cada
 * palavra dele. `words` vem vazio quando o provedor não deu o tempo.
 */
export interface TextAudioPieceView extends AudioClipView, SpeechPiece {
  index: number
  words: SpokenWord[]
}

const SPACE = /\s/

/** Tira os espaços das pontas de text[start, end); null se não sobra nada. */
function trimSpan(text: string, start: number, end: number) {
  while (start < end && SPACE.test(text.charAt(start))) start++
  while (end > start && SPACE.test(text.charAt(end - 1))) end--
  return start < end ? { start, end } : null
}

/**
 * Corta um texto em pedaços para falar: um por parágrafo (as quebras de
 * linha). Um parágrafo maior que `maxChars` junta frases inteiras
 * (Intl.Segmenter no locale do adapter) até o limite, e só quebra uma
 * frase maior que o limite, de preferência num espaço. Os pedaços saem
 * em ordem, sem espaços nas pontas e nunca vazios.
 */
export function speechPieces(
  adapter: Pick<LanguageAdapter, 'locale'>,
  text: string,
  maxChars: number
): SpeechPiece[] {
  return cutParagraphs(text, (span) =>
    span.end - span.start <= maxChars ? [span] : splitParagraph(adapter, text, span, maxChars, true)
  )
}

/**
 * Corta um texto em frases, para o shadowing do leitor: cada frase de cada
 * parágrafo (Intl.Segmenter no locale do adapter) é um pedaço, inteira.
 * Só uma frase maior que `maxChars` é quebrada, de preferência num espaço.
 * Os pedaços saem em ordem, sem espaços nas pontas, nunca vazios.
 */
export function speechSentences(
  adapter: Pick<LanguageAdapter, 'locale'>,
  text: string,
  maxChars: number
): SpeechPiece[] {
  return cutParagraphs(text, (span) => splitParagraph(adapter, text, span, maxChars, false))
}

/** Cada parágrafo (linha com texto) cortado por `split`, com o número dele. */
function cutParagraphs(
  text: string,
  split: (span: { start: number; end: number }) => { start: number; end: number }[]
): SpeechPiece[] {
  const pieces: SpeechPiece[] = []
  let paragraph = 0

  for (const line of text.matchAll(/[^\r\n]+/g)) {
    const span = trimSpan(text, line.index, line.index + line[0].length)
    if (!span) continue
    for (const { start, end } of split(span)) pieces.push({ start, end, paragraph })
    paragraph++
  }
  return pieces
}

/** As frases de um parágrafo; com `join`, juntadas até o limite. */
function splitParagraph(
  adapter: Pick<LanguageAdapter, 'locale'>,
  text: string,
  paragraph: { start: number; end: number },
  maxChars: number,
  join: boolean
) {
  const segmenter = new Intl.Segmenter(adapter.locale, { granularity: 'sentence' })
  const spans: { start: number; end: number }[] = []
  let current: { start: number; end: number } | null = null

  for (const { segment, index } of segmenter.segment(text.slice(paragraph.start, paragraph.end))) {
    const from = paragraph.start + index
    let sentence = trimSpan(text, from, from + segment.length)
    if (!sentence) continue
    if (join && current && sentence.end - current.start <= maxChars) {
      current.end = sentence.end
      continue
    }
    if (current) spans.push(current)
    current = null

    // frase maior que o limite: quebra, de preferência num espaço
    while (sentence && sentence.end - sentence.start > maxChars) {
      const space = text.lastIndexOf(' ', sentence.start + maxChars)
      const cut = space > sentence.start + maxChars / 2 ? space : sentence.start + maxChars
      const head = trimSpan(text, sentence.start, cut)
      if (head) spans.push(head)
      sentence = trimSpan(text, cut, sentence.end)
    }
    current = sentence
  }
  if (current) spans.push(current)
  return spans
}
