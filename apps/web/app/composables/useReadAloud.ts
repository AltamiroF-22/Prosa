import type { LanguageAdapter, SpokenWord } from '@prosa/shared'
import type { PlayResult } from './useAudio'

/** O "Ouvir tudo" do leitor: parado, tocando ou pausado (mantém o lugar e o destaque). */
export type ReadAloudStatus = 'parado' | 'tocando' | 'pausado'

/** A palavra falada, em caracteres do texto inteiro. */
export interface SpokenRange {
  start: number
  end: number
}

/** Um áudio com o tempo de cada palavra: um pedaço do texto ou uma frase solta. */
export interface TimedWords {
  words: readonly SpokenWord[]
}

/**
 * A palavra falada no instante `t` (segundos no áudio do pedaço): a última
 * que já começou. Entre duas palavras, o destaque fica na anterior, para não
 * piscar; antes da primeira (o silêncio do começo), nenhuma.
 */
export function wordAt(words: readonly SpokenWord[], t: number): SpokenWord | null {
  let low = 0
  let high = words.length - 1
  let found: SpokenWord | null = null
  while (low <= high) {
    const middle = (low + high) >> 1
    const word = words[middle]!
    if (word.t0 <= t) {
      found = word
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return found
}

/**
 * A palavra falada (`spoken`) de um áudio que toca: a cada quadro, o tempo
 * do arquivo diz a palavra. Usado pelo "Ouvir tudo" e pelo shadowing.
 */
export function useSpokenWord() {
  const spoken = ref<SpokenRange | null>(null)
  /** O pedaço que está tocando e o arquivo dele. */
  let current: { piece: TimedWords; player: HTMLAudioElement } | null = null
  let frame = 0

  function show(word: SpokenWord | null) {
    const now = spoken.value
    if (word?.start === now?.start && word?.end === now?.end) return
    spoken.value = word ? { start: word.start, end: word.end } : null
  }

  function tick() {
    frame = 0
    if (!current) return
    const { piece, player } = current
    show(player.ended ? null : wordAt(piece.words, player.currentTime))
    frame = requestAnimationFrame(tick)
  }

  /** Passa a seguir este arquivo (o pedaço que começou a tocar). */
  function follow(piece: TimedWords, player: HTMLAudioElement) {
    current = { piece, player }
    if (!frame) frame = requestAnimationFrame(tick)
  }

  /** Para de seguir e tira o destaque. */
  function clear() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    current = null
    spoken.value = null
  }

  onScopeDispose(clear)

  return { spoken: readonly(spoken), follow, clear }
}

/**
 * O "Ouvir tudo" com a palavra falada (`spoken`): a cada quadro, o tempo
 * do áudio do pedaço que toca diz a palavra. Sem o tempo das palavras (a
 * voz do navegador), toca sem destaque.
 */
export function useReadAloud() {
  const audio = useAudio()
  const words = useSpokenWord()
  const status = ref<ReadAloudStatus>('parado')
  /** Muda a cada start()/stop(): o fim de uma leitura antiga não mexe na nova. */
  let session = 0

  function reset() {
    words.clear()
    status.value = 'parado'
  }

  async function start(textId: number, body: string, adapter: LanguageAdapter): Promise<PlayResult> {
    stop()
    const mine = ++session
    status.value = 'tocando'

    const result = await audio.playText(textId, body, adapter, {
      onPiece: (piece, player) => {
        if (mine === session) words.follow(piece, player)
      },
    })
    if (mine === session) reset()
    return result
  }

  function pause() {
    if (status.value !== 'tocando') return
    audio.pause()
    status.value = 'pausado'
  }

  function resume() {
    if (status.value !== 'pausado') return
    audio.resume()
    status.value = 'tocando'
  }

  function stop() {
    session++
    audio.stop()
    reset()
  }

  return {
    status: readonly(status),
    spoken: words.spoken,
    start,
    pause,
    resume,
    stop,
    notice: audio.notice,
  }
}
