import type { LanguageAdapter, SpeechPiece } from '@prosa/shared'
import type { PlayResult } from './useAudio'

/**
 * Onde o shadowing está:
 * - `parado`: fora do shadowing;
 * - `carregando`: pedindo as frases do texto;
 * - `ouvindo`: a voz fala a frase (no modo sombra, já gravando junto);
 * - `gravando`: a pessoa repete a frase em voz alta;
 * - `comparando`: a voz e depois a gravação, uma depois da outra;
 * - `escolha`: esperando a pessoa seguir, repetir ou ir mais devagar.
 */
export type ShadowingPhase = 'parado' | 'carregando' | 'ouvindo' | 'gravando' | 'comparando' | 'escolha'

/**
 * - `eco`: ouve a frase inteira e repete depois;
 * - `sombra`: repete junto com a voz (a gravação começa com ela).
 */
export type ShadowingMode = 'eco' | 'sombra'

/** No modo sombra, quanto a gravação continua depois que a voz acaba. */
export const SHADOW_TAIL_MS = 1500
/** O máximo de uma gravação, qualquer que seja a frase. */
export const MAX_TAKE_MS = 30_000

/**
 * Quanto tempo a pessoa tem para repetir, no modo eco: proporcional à
 * frase (uma vez e meia o tempo da voz, mais 1,5 s para começar), entre 3 s
 * e MAX_TAKE_MS. "Terminei" encerra antes.
 */
export function takeWindowMs(voiceMs: number) {
  return Math.round(Math.min(MAX_TAKE_MS, Math.max(3000, voiceMs * 1.5 + 1500)))
}

/** A frase que contém (ou vem logo depois de) a posição `at` do texto. */
export function sentenceIndexAt(sentences: readonly SpeechPiece[], at: number) {
  const index = sentences.findIndex((sentence) => at < sentence.end)
  return index === -1 ? sentences.length - 1 : index
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * O shadowing do leitor (VUL-13): treinar a pronúncia frase por frase.
 *
 * 1. A voz fala a frase inteira (gerada sozinha, nunca recortada), com a
 *    palavra falada destacada (`spoken`).
 * 2. A pessoa repete em voz alta e o app grava: depois da voz (eco) ou
 *    junto com ela (sombra). A gravação para sozinha num tempo proporcional
 *    à frase, ou quando a pessoa aperta "Terminei".
 * 3. Ela ouve a voz e a gravação dela, uma depois da outra.
 * 4. Segue para a próxima, repete a mesma ou liga o "mais devagar".
 *
 * A gravação fica só nesta aba (useRecorder): nada vai para o servidor, e
 * nada é guardado. As vezes que cada frase foi treinada (`takes`) valem só
 * enquanto o texto está aberto.
 */
export function useShadowing(options: { onNotice?: (message: string) => void } = {}) {
  const audio = useAudio()
  const audioApi = useAudioApi()
  const recorder = useRecorder()
  const words = useSpokenWord()

  const phase = ref<ShadowingPhase>('parado')
  const mode = ref<ShadowingMode>('eco')
  const slow = ref(false)
  const sentences = shallowRef<SpeechPiece[]>([])
  const index = ref(0)
  /** Quantas vezes cada frase foi gravada, nesta sessão. */
  const takes = ref<Record<number, number>>({})
  /** O microfone faltou nesta frase: segue sem gravar. */
  const noMic = ref(false)

  let text: { id: number; body: string; adapter: LanguageAdapter } | null = null
  /** Muda a cada frase, stop() ou comparação: o que era de antes não mexe no estado. */
  let session = 0

  const active = computed(() => phase.value !== 'parado')
  const sentence = computed(() => (active.value ? (sentences.value[index.value] ?? null) : null))

  function notify(result: PlayResult) {
    if (!text) return
    const message = audio.notice(text.adapter, result)
    if (message) options.onNotice?.(message)
  }

  /** A voz fala a frase; termina quando ela acaba. Devolve quanto durou, em ms. */
  function voice(mine: number): Promise<number> {
    const current = text
    const piece = sentences.value[index.value]
    if (!current || !piece) return Promise.resolve(0)
    return new Promise((resolve) => {
      let startedAt: number | null = null
      let ended = false
      const finish = () => {
        if (startedAt === null || !ended) return
        resolve(performance.now() - startedAt)
      }
      void audio
        .playSentence(current.id, index.value, current.body.slice(piece.start, piece.end), current.adapter, {
          slow: slow.value,
          onPiece: (clip, player) => {
            if (mine === session) words.follow(clip, player)
          },
          onEnd: () => {
            ended = true
            finish()
          },
        })
        .then((result) => {
          // o áudio começou (ou nem tocou) agora: a espera do servidor não conta
          startedAt = performance.now()
          if (mine === session) notify(result)
          finish()
        })
    })
  }

  /** A gravação da pessoa, até o fim. */
  function playTake(url: string) {
    return new Promise<void>((resolve) => {
      void audio.playLocal(url, { onEnd: resolve })
    })
  }

  function reset() {
    session++
    audio.stop()
    recorder.cancel()
    words.clear()
  }

  /** Abre o shadowing no texto, na frase que contém `at` (ou na primeira). Devolve um erro, ou null. */
  async function open(textId: number, body: string, adapter: LanguageAdapter, at?: number) {
    if (text?.id === textId && sentences.value.length > 0) {
      void run(at === undefined ? index.value : sentenceIndexAt(sentences.value, at))
      return null
    }
    stop()
    const mine = session
    phase.value = 'carregando'
    let list: SpeechPiece[]
    try {
      list = (await audioApi.textSentences(textId)).pieces
    } catch {
      if (mine === session) phase.value = 'parado'
      return 'Não deu para preparar as frases do texto. Tente de novo.'
    }
    if (mine !== session) return null
    if (list.length === 0) {
      phase.value = 'parado'
      return 'Este texto não tem frases para treinar.'
    }
    text = { id: textId, body, adapter }
    sentences.value = list
    takes.value = {}
    void run(at === undefined ? 0 : sentenceIndexAt(list, at))
    return null
  }

  /** Uma volta completa numa frase: ouvir, repetir, comparar. */
  async function run(target: number) {
    if (!text || !sentences.value[target]) return
    reset()
    const mine = session
    index.value = target
    noMic.value = false
    recorder.clear()

    // sombra: a gravação começa antes da voz, para pegar a pessoa junto
    let take = mode.value === 'sombra' ? await recorder.start(MAX_TAKE_MS) : null
    if (mine !== session) return
    if (mode.value === 'sombra' && !take) noMic.value = true

    phase.value = 'ouvindo'
    const voiceMs = await voice(mine)
    if (mine !== session) return

    if (mode.value === 'eco') {
      phase.value = 'gravando'
      take = await recorder.start(takeWindowMs(voiceMs))
      if (mine !== session) return
      if (!take) noMic.value = true
    } else if (take) {
      // a pessoa costuma terminar um pouco depois da voz
      phase.value = 'gravando'
      await Promise.race([wait(SHADOW_TAIL_MS), take.done])
      if (mine !== session) return
      recorder.stop()
    }

    const url = take ? await take.done : null
    if (mine !== session) return
    if (!url) {
      phase.value = 'escolha'
      return
    }
    takes.value = { ...takes.value, [target]: (takes.value[target] ?? 0) + 1 }
    await compare(mine)
  }

  /** A voz e depois a gravação da pessoa. */
  async function compare(mine?: number) {
    if (mine === undefined) {
      reset()
      mine = session
    }
    phase.value = 'comparando'
    await voice(mine)
    if (mine !== session) return
    const url = recorder.url.value
    if (url) await playTake(url)
    if (mine === session) phase.value = 'escolha'
  }

  /**
   * "Mais devagar" (ou de volta ao normal): vale já, e a frase recomeça na
   * velocidade nova, para a pessoa ouvir a diferença.
   */
  function toggleSlow() {
    slow.value = !slow.value
    if (phase.value !== 'parado' && phase.value !== 'carregando') void run(index.value)
  }

  /** "Terminei": para a gravação antes do tempo. */
  function finishTake() {
    recorder.stop()
  }

  function stop() {
    reset()
    recorder.clear()
    phase.value = 'parado'
    noMic.value = false
  }

  /** Esquece o texto (outro texto foi aberto). */
  function close() {
    stop()
    text = null
    sentences.value = []
    takes.value = {}
  }

  onScopeDispose(close)

  return {
    phase: readonly(phase),
    mode,
    slow,
    active,
    index: readonly(index),
    count: computed(() => sentences.value.length),
    sentence,
    spoken: words.spoken,
    takes: readonly(takes),
    hasTake: computed(() => recorder.url.value !== null),
    noMic: readonly(noMic),
    open,
    run,
    repeat: () => run(index.value),
    next: () => run(index.value + 1),
    previous: () => run(index.value - 1),
    compare: () => compare(),
    finishTake,
    toggleSlow,
    stop,
    close,
  }
}
