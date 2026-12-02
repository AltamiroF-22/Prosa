import { FetchError } from 'ofetch'
import {
  AUDIO_ERROR_CODES,
  AUDIO_SLOW_RATE,
  pickVoice,
  splitForSpeech,
  type AudioErrorCode,
  type AudioUnavailable,
  type AudioVoice,
  type LanguageAdapter,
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
  voice?: AudioVoice
}

/** Tamanho de cada pedaço de um texto longo, abaixo do máximo da API. */
const CHUNK_CHARS = 280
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

/** Termina quando o arquivo acaba, é pausado (stop) ou dá erro. */
const finished = (audio: HTMLAudioElement) =>
  new Promise<void>((resolve) => {
    for (const event of ['ended', 'pause', 'error']) {
      audio.addEventListener(event, () => resolve(), { once: true })
    }
  })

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

  function stop() {
    run++
    player?.pause()
    player = null
    if (speechSupported()) window.speechSynthesis.cancel()
  }

  async function playFile(src: string, slow: boolean) {
    const audio = new Audio(src)
    // o navegador mantém o tom ao desacelerar (preservesPitch)
    audio.playbackRate = slow ? AUDIO_SLOW_RATE : 1
    player = audio
    await audio.play()
    return audio
  }

  async function serverUrl(
    text: string,
    adapter: LanguageAdapter,
    voice: AudioVoice
  ): Promise<{ url: string } | { reason: AudioFallbackReason }> {
    try {
      return { url: (await audioApi.clip(text, adapter.code, voice)).url }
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
    const server = await serverUrl(text, adapter, options.voice ?? 'f')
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
   * Um texto longo (o leitor): frase a frase, cada uma pelo mesmo caminho e
   * com o próprio cache. Se o áudio gerado falha no meio, a voz do navegador
   * lê o resto.
   */
  async function playLong(
    text: string,
    adapter: LanguageAdapter,
    options: PlayOptions = {}
  ): Promise<PlayResult> {
    stop()
    const mine = run
    const slow = options.slow ?? false
    const chunks = splitForSpeech(adapter, text, CHUNK_CHARS)

    for (const [index, chunk] of chunks.entries()) {
      if (run !== mine) break
      const server = await serverUrl(chunk, adapter, options.voice ?? 'f')
      if (run !== mine) break

      const rest = () => chunks.slice(index).join(' ')
      if (!('url' in server)) return speakWithBrowser(rest(), adapter, slow, server.reason)
      try {
        await finished(await playFile(server.url, slow))
      } catch {
        player = null
        return speakWithBrowser(rest(), adapter, slow, 'rede')
      }
    }
    return { via: chunks.length > 0 ? 'generated' : 'none', reason: null, browser: null }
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

  return { play, playWord, playLong, stop, notice }
}

/** Só para testes: esquece os avisos já dados. */
export function resetAudioNotices() {
  noticed.clear()
}
