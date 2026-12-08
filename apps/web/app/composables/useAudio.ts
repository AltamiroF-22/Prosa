import { FetchError } from 'ofetch'
import {
  AUDIO_ERROR_CODES,
  AUDIO_SLOW_RATE,
  pickVoice,
  type AudioErrorCode,
  type AudioUnavailable,
  type LanguageAdapter,
  type SpeechPiece,
  type TextAudioPieceView,
} from '@prosa/shared'

/** Por onde o áudio saiu. `none`: nada tocou. */
export type AudioVia = 'recording' | 'generated' | 'voice' | 'none'

/** Por que o áudio gerado não veio: um código da API, ou `rede` (sem resposta do servidor). */
export type AudioFallbackReason = AudioErrorCode | 'rede'

export interface PlayResult {
  via: AudioVia
  /** Preenchido quando caiu para a voz do navegador. */
  reason: AudioFallbackReason | null
  /** Por que nem a voz do navegador falou. */
  browser: 'no-voice' | 'unsupported' | null
}

export interface PlayOptions {
  /** Velocidade lenta (ditado): o mesmo arquivo, tocado mais devagar. */
  slow?: boolean
}

export interface PlayTextOptions extends PlayOptions {
  /** Cada pedaço quando começa a tocar: as palavras dele com o tempo, e o áudio. */
  onPiece?: (piece: TextAudioPieceView, audio: HTMLAudioElement) => void
}

/** Um pedaço pedido ao servidor: o áudio (já carregando), ou por que não veio. */
type FetchedPiece =
  | { piece: TextAudioPieceView; audio: HTMLAudioElement }
  | { reason: AudioFallbackReason }

const VOICES_TIMEOUT_MS = 1500

const REASONS: Record<AudioFallbackReason, string> = {
  sem_credito: 'a chave de voz está sem crédito. Dá para cadastrar a sua em Configurações.',
  limite_provedor: 'o provedor de voz está ocupado.',
  provedor_fora: 'o provedor de voz não respondeu.',
  nao_configurado: 'ainda não há voz gerada para este idioma.',
  chave_invalida: 'o provedor recusou a chave de voz. Confira em Configurações.',
  limite_usuario: 'você chegou ao limite de áudio gerado de hoje. Dá para cadastrar a sua chave em Configurações.',
  teto_mensal: 'o app chegou ao teto de áudio do mês. Dá para cadastrar a sua chave em Configurações.',
  rede: 'não deu para falar com o servidor.',
}

/** Cada motivo de queda para a voz do navegador é avisado uma vez por sessão. */
const noticed = new Set<AudioFallbackReason>()

function reasonOf(error: unknown): AudioFallbackReason {
  if (error instanceof FetchError) {
    if (error.status === undefined) return 'rede'
    const code = (error.data as Partial<AudioUnavailable> | undefined)?.code
    if (code && (AUDIO_ERROR_CODES as readonly string[]).includes(code)) return code
  }
  return 'provedor_fora'
}

/** As vozes do Chrome chegam depois de a página abrir: espera o voiceschanged. */
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis
  const now = synth.getVoices()
  if (now.length > 0) return Promise.resolve(now)

  return new Promise((resolve) => {
    const done = () => {
      synth.removeEventListener('voiceschanged', done)
      clearTimeout(timer)
      resolve(synth.getVoices())
    }
    const timer = setTimeout(done, VOICES_TIMEOUT_MS)
    synth.addEventListener('voiceschanged', done)
  })
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Um arquivo que começa a carregar já, para tocar depois. */
function preload(src: string) {
  const audio = new Audio(src)
  audio.preload = 'auto'
  return audio
}

/**
 * Todo áudio do app, na ordem:
 * 1. mandarim, palavra solta: a gravação humana (audio-cmn), quando existe;
 * 2. o áudio gerado no servidor (GET /audio): o arquivo já salvo ou gerado
 *    agora. O servidor decide a chave, o cache e os limites;
 * 3. a voz do navegador, com um aviso discreto (`notice`).
 */
export function useAudio() {
  const audioApi = useAudioApi()
  const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window
  let player: HTMLAudioElement | null = null
  /** Muda a cada stop(): uma sequência em andamento vê e para. */
  let run = 0
  /** Solta quem espera o arquivo atual acabar (stop). */
  let interrupt: (() => void) | null = null

  function stop() {
    run++
    player?.pause()
    player = null
    interrupt?.()
    if (speechSupported()) window.speechSynthesis.cancel()
  }

  /**
   * Pausa o que está tocando, sem perder o lugar. Pausar não termina o
   * arquivo: a sequência do "Ouvir tudo" espera o continuar.
   */
  function pause() {
    player?.pause()
    if (speechSupported()) window.speechSynthesis.pause()
  }

  /** Continua de onde pausou. */
  function resume() {
    void player?.play().catch(() => undefined)
    if (speechSupported()) window.speechSynthesis.resume()
  }

  /** Termina quando o arquivo acaba, dá erro ou o stop() interrompe. Pausar não termina. */
  function finished(audio: HTMLAudioElement) {
    return new Promise<void>((resolve) => {
      const done = () => {
        if (interrupt === done) interrupt = null
        resolve()
      }
      interrupt = done
      for (const event of ['ended', 'error']) {
        audio.addEventListener(event, done, { once: true })
      }
    })
  }

  async function playFile(src: string, slow: boolean) {
    const audio = new Audio(src)
    // o navegador mantém o tom ao desacelerar (preservesPitch)
    audio.playbackRate = slow ? AUDIO_SLOW_RATE : 1
    player = audio
    await audio.play()
    return audio
  }

  /** O áudio gerado, na voz que o usuário escolheu em Configurações (ou a padrão). */
  async function serverUrl(
    text: string,
    adapter: LanguageAdapter
  ): Promise<{ url: string } | { reason: AudioFallbackReason }> {
    try {
      return { url: (await audioApi.clip(text, adapter.code)).url }
    } catch (error) {
      return { reason: reasonOf(error) }
    }
  }

  async function speakWithBrowser(
    text: string,
    adapter: LanguageAdapter,
    slow: boolean,
    reason: AudioFallbackReason | null
  ): Promise<PlayResult> {
    if (!speechSupported()) return { via: 'none', reason, browser: 'unsupported' }
    const voice = pickVoice(await loadVoices(), adapter)
    // sem voz do idioma, o navegador ficaria mudo (ou leria com sotaque errado)
    if (!voice) return { via: 'none', reason, browser: 'no-voice' }

    window.speechSynthesis.cancel()
    // o Chrome ignora um speak() chamado logo depois do cancel()
    await wait(60)
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = adapter.speechRate * (slow ? AUDIO_SLOW_RATE : 1)
    window.speechSynthesis.speak(utterance)
    return { via: 'voice', reason, browser: null }
  }

  /** Uma frase ou trecho curto: o áudio gerado, ou a voz do navegador. */
  async function play(
    text: string,
    adapter: LanguageAdapter,
    options: PlayOptions = {}
  ): Promise<PlayResult> {
    stop()
    const slow = options.slow ?? false
    const server = await serverUrl(text, adapter)
    if ('url' in server) {
      try {
        await playFile(server.url, slow)
        return { via: 'generated', reason: null, browser: null }
      } catch {
        player = null
        return speakWithBrowser(text, adapter, slow, 'rede')
      }
    }
    return speakWithBrowser(text, adapter, slow, server.reason)
  }

  /** Uma palavra solta: antes de tudo, a gravação humana, se o idioma tem. */
  async function playWord(
    term: string,
    adapter: LanguageAdapter,
    options: PlayOptions = {}
  ): Promise<PlayResult> {
    stop()
    const path = adapter.wordAudioPath(term)
    if (path && typeof Audio !== 'undefined') {
      try {
        await playFile(`/audio/${path.split('/').map(encodeURIComponent).join('/')}`, options.slow ?? false)
        return { via: 'recording', reason: null, browser: null }
      } catch {
        // sem gravação para essa palavra: segue a ordem
        player = null
      }
    }
    return play(term, adapter, options)
  }

  /**
   * Um texto do leitor (o "Ouvir tudo"): um pedaço (parágrafo) por vez,
   * como o servidor cortou, cada um com o próprio cache e o tempo de cada
   * palavra (`onPiece`). O próximo pedaço é pedido enquanto o atual toca,
   * para não haver pausa. Se o áudio gerado falha, a voz do navegador lê
   * do pedaço que falhou até o fim.
   */
  async function playText(
    textId: number,
    body: string,
    adapter: LanguageAdapter,
    options: PlayTextOptions = {}
  ): Promise<PlayResult> {
    stop()
    const mine = run
    const slow = options.slow ?? false

    let pieces: SpeechPiece[]
    try {
      pieces = (await audioApi.textPieces(textId)).pieces
    } catch (error) {
      if (run !== mine) return { via: 'none', reason: null, browser: null }
      return speakWithBrowser(body, adapter, slow, reasonOf(error))
    }

    // o arquivo já começa a carregar antes da vez dele
    const fetchPiece = (index: number): Promise<FetchedPiece> =>
      audioApi.textPiece(textId, index).then(
        (piece) => ({ piece, audio: preload(piece.url) }),
        (error: unknown) => ({ reason: reasonOf(error) })
      )

    let next = pieces.length > 0 ? fetchPiece(0) : null
    for (const [index, piece] of pieces.entries()) {
      const fetched = await (next ?? fetchPiece(index))
      if (run !== mine) break
      next = index + 1 < pieces.length ? fetchPiece(index + 1) : null

      const rest = body.slice(piece.start)
      if ('reason' in fetched) return speakWithBrowser(rest, adapter, slow, fetched.reason)
      try {
        const audio = fetched.audio
        audio.playbackRate = slow ? AUDIO_SLOW_RATE : 1
        player = audio
        await audio.play()
        options.onPiece?.(fetched.piece, audio)
        if (run !== mine) break
        await finished(audio)
      } catch {
        player = null
        return speakWithBrowser(rest, adapter, slow, 'rede')
      }
    }
    return { via: pieces.length > 0 ? 'generated' : 'none', reason: null, browser: null }
  }

  /**
   * O aviso para mostrar depois de tocar, ou null. Sem voz nenhuma, sempre
   * avisa; caindo para a voz do navegador, avisa uma vez por motivo.
   */
  function notice(adapter: LanguageAdapter, result: PlayResult): string | null {
    if (result.browser === 'unsupported') return 'Este navegador não tem voz.'
    if (result.browser === 'no-voice') {
      return (
        `Este navegador não tem voz de ${adapter.label}. No Windows: Configurações → Hora e idioma → ` +
        'Fala → Adicionar vozes, e abra o navegador de novo. No Edge já funciona.'
      )
    }
    if (result.via === 'voice' && result.reason && !noticed.has(result.reason)) {
      noticed.add(result.reason)
      return `Voz do navegador: ${REASONS[result.reason]}`
    }
    return null
  }

  return { play, playWord, playText, stop, pause, resume, notice }
}

/** Só para testes: esquece os avisos já dados. */
export function resetAudioNotices() {
  noticed.clear()
}
