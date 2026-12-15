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
  type TimedAudioView,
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
  /**
   * Quando o som acaba: no fim, num erro, no stop() (inclusive o de outro
   * play) ou quando nada tocou. Chamado uma vez.
   */
  onEnd?: () => void
}

export interface PlayLocalOptions extends PlayOptions {
  /** Tocar só um trecho do arquivo, em ms (a palavra da pessoa na nota de pronúncia). */
  fromMs?: number
  toMs?: number
}

export interface PlayTextOptions extends PlayOptions {
  /** Cada pedaço quando começa a tocar: as palavras dele com o tempo, e o áudio. */
  onPiece?: (piece: TextAudioPieceView, audio: HTMLAudioElement) => void
}

export interface PlayTimedOptions extends PlayOptions {
  /** Quando começa a tocar: as palavras com o tempo, e o áudio. */
  onTimed?: (clip: TimedAudioView, audio: HTMLAudioElement) => void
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

/** Um play que outro play (ou o stop) passou na frente: não toca nada. */
const OVERTAKEN: PlayResult = { via: 'none', reason: null, browser: null }

/**
 * A velocidade do arquivo. O `defaultPlaybackRate` também: o carregamento
 * do arquivo volta o `playbackRate` para ele, e o lento se perderia.
 */
function setRate(audio: HTMLAudioElement, slow: boolean) {
  const rate = slow ? AUDIO_SLOW_RATE : 1
  audio.defaultPlaybackRate = rate
  audio.playbackRate = rate
}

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
  /** O `onEnd` do play em andamento. */
  let ending: (() => void) | null = null

  /** O som do play em andamento acabou (ou nem tocou): avisa quem pediu, uma vez. */
  function settle() {
    const done = ending
    ending = null
    done?.()
  }

  function stop() {
    run++
    player?.pause()
    player = null
    interrupt?.()
    settle()
    if (speechSupported()) window.speechSynthesis.cancel()
  }

  /** Começa um play: para o anterior e guarda o `onEnd` deste. Devolve a vez dele. */
  function begin(options: PlayOptions) {
    stop()
    ending = options.onEnd ?? null
    return run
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

  async function playFile(src: string, slow: boolean, fromMs = 0) {
    const audio = new Audio(src)
    // antes de carregar, vale como o ponto de partida
    if (fromMs > 0) audio.currentTime = fromMs / 1000
    // o navegador mantém o tom ao desacelerar (preservesPitch)
    setRate(audio, slow)
    player = audio
    let started = false
    audio.addEventListener('ended', () => player === audio && settle(), { once: true })
    // o erro de um arquivo que nem começou é de quem chamou (que tenta o próximo)
    audio.addEventListener('error', () => started && player === audio && settle(), { once: true })
    await audio.play()
    started = true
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
    reason: AudioFallbackReason | null,
    mine: number
  ): Promise<PlayResult> {
    const silent = (browser: PlayResult['browser']): PlayResult => {
      settle()
      return { via: 'none', reason, browser }
    }
    if (!speechSupported()) return silent('unsupported')
    const voice = pickVoice(await loadVoices(), adapter)
    if (run !== mine) return OVERTAKEN
    // sem voz do idioma, o navegador ficaria mudo (ou leria com sotaque errado)
    if (!voice) return silent('no-voice')

    window.speechSynthesis.cancel()
    // o Chrome ignora um speak() chamado logo depois do cancel()
    await wait(60)
    if (run !== mine) return OVERTAKEN
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = adapter.speechRate * (slow ? AUDIO_SLOW_RATE : 1)
    const done = () => run === mine && settle()
    utterance.onend = done
    utterance.onerror = done
    window.speechSynthesis.speak(utterance)
    return { via: 'voice', reason, browser: null }
  }

  /** O áudio gerado no servidor ou, sem ele, a voz do navegador. */
  async function generated(
    text: string,
    adapter: LanguageAdapter,
    slow: boolean,
    mine: number
  ): Promise<PlayResult> {
    const server = await serverUrl(text, adapter)
    // outro play começou enquanto este esperava o servidor: ele não toca
    if (run !== mine) return OVERTAKEN
    if ('url' in server) {
      try {
        await playFile(server.url, slow)
        return { via: 'generated', reason: null, browser: null }
      } catch {
        if (run !== mine) return OVERTAKEN
        player = null
        return speakWithBrowser(text, adapter, slow, 'rede', mine)
      }
    }
    return speakWithBrowser(text, adapter, slow, server.reason, mine)
  }

  /**
   * Uma frase ou trecho curto: o áudio gerado, ou a voz do navegador.
   * Um play novo para o anterior, mesmo que ele ainda esteja esperando o
   * servidor.
   */
  async function play(
    text: string,
    adapter: LanguageAdapter,
    options: PlayOptions = {}
  ): Promise<PlayResult> {
    const mine = begin(options)
    return generated(text, adapter, options.slow ?? false, mine)
  }

  /** Uma palavra solta: antes de tudo, a gravação humana, se o idioma tem. */
  async function playWord(
    term: string,
    adapter: LanguageAdapter,
    options: PlayOptions = {}
  ): Promise<PlayResult> {
    const mine = begin(options)
    const slow = options.slow ?? false
    const path = adapter.wordAudioPath(term)
    if (path && typeof Audio !== 'undefined') {
      try {
        await playFile(`/audio/${path.split('/').map(encodeURIComponent).join('/')}`, slow)
        return { via: 'recording', reason: null, browser: null }
      } catch {
        if (run !== mine) return OVERTAKEN
        // sem gravação para essa palavra: segue a ordem
        player = null
      }
    }
    return generated(term, adapter, slow, mine)
  }

  /**
   * Uma frase do texto do leitor (o shadowing): gerada inteira e sozinha no
   * servidor, nunca recortada do áudio do parágrafo, com o tempo de cada
   * palavra (`onPiece`). Sem o áudio gerado, a voz do navegador lê `text`.
   */
  async function playSentence(
    textId: number,
    index: number,
    text: string,
    adapter: LanguageAdapter,
    options: PlayTextOptions = {}
  ): Promise<PlayResult> {
    const mine = begin(options)
    const slow = options.slow ?? false
    let piece: TextAudioPieceView
    try {
      piece = await audioApi.textSentence(textId, index)
    } catch (error) {
      if (run !== mine) return OVERTAKEN
      return speakWithBrowser(text, adapter, slow, reasonOf(error), mine)
    }
    if (run !== mine) return OVERTAKEN
    try {
      const audio = await playFile(piece.url, slow)
      options.onPiece?.(piece, audio)
      return { via: 'generated', reason: null, browser: null }
    } catch {
      if (run !== mine) return OVERTAKEN
      player = null
      return speakWithBrowser(text, adapter, slow, 'rede', mine)
    }
  }

  /**
   * Uma frase solta (a revisão) com o tempo de cada palavra (`onTimed`):
   * como `play`, pelo mesmo cache. Sem o áudio gerado, a voz do navegador
   * lê `text`, sem o tempo.
   */
  async function playTimed(
    text: string,
    adapter: LanguageAdapter,
    options: PlayTimedOptions = {}
  ): Promise<PlayResult> {
    const mine = begin(options)
    const slow = options.slow ?? false
    let clip: TimedAudioView
    try {
      clip = await audioApi.timedClip(text, adapter.code)
    } catch (error) {
      if (run !== mine) return OVERTAKEN
      return speakWithBrowser(text, adapter, slow, reasonOf(error), mine)
    }
    if (run !== mine) return OVERTAKEN
    try {
      const audio = await playFile(clip.url, slow)
      options.onTimed?.(clip, audio)
      return { via: 'generated', reason: null, browser: null }
    } catch {
      if (run !== mine) return OVERTAKEN
      player = null
      return speakWithBrowser(text, adapter, slow, 'rede', mine)
    }
  }

  /** Para o arquivo quando ele passa de `seconds` (o fim do trecho). */
  function stopAt(audio: HTMLAudioElement, seconds: number, mine: number) {
    const timer = setInterval(() => {
      if (run !== mine || player !== audio || audio.ended) {
        clearInterval(timer)
        return
      }
      if (audio.currentTime < seconds) return
      clearInterval(timer)
      audio.pause()
      player = null
      settle()
    }, 20)
  }

  /**
   * Um arquivo local, como a gravação da própria pessoa (um blob da aba).
   * Também passa pelo "um som por vez".
   */
  async function playLocal(src: string, options: PlayLocalOptions = {}): Promise<PlayResult> {
    const mine = begin(options)
    try {
      const audio = await playFile(src, options.slow ?? false, options.fromMs)
      if (options.toMs !== undefined) stopAt(audio, options.toMs / 1000, mine)
      return { via: 'recording', reason: null, browser: null }
    } catch {
      if (run !== mine) return OVERTAKEN
      player = null
      settle()
      return { via: 'none', reason: null, browser: null }
    }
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
      if (run !== mine) return OVERTAKEN
      return speakWithBrowser(body, adapter, slow, reasonOf(error), mine)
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
      if ('reason' in fetched) return speakWithBrowser(rest, adapter, slow, fetched.reason, mine)
      try {
        const audio = fetched.audio
        setRate(audio, slow)
        player = audio
        await audio.play()
        options.onPiece?.(fetched.piece, audio)
        if (run !== mine) break
        await finished(audio)
      } catch {
        if (run !== mine) return OVERTAKEN
        player = null
        return speakWithBrowser(rest, adapter, slow, 'rede', mine)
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

  return { play, playWord, playSentence, playTimed, playLocal, playText, stop, pause, resume, notice }
}

/** Só para testes: esquece os avisos já dados. */
export function resetAudioNotices() {
  noticed.clear()
}
