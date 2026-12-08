import type { LanguageAdapter, SpokenWord, TextAudioPieceView } from '@prosa/shared'
import type { PlayResult } from './useAudio'

/** O "Ouvir tudo" do leitor: parado, tocando ou pausado (mantém o lugar e o destaque). */
export type ReadAloudStatus = 'parado' | 'tocando' | 'pausado'

/** A palavra falada, em caracteres do texto inteiro. */
export interface SpokenRange {
  start: number
  end: number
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
 * O "Ouvir tudo" com a palavra falada (`spoken`): a cada quadro, o tempo
 * do áudio do pedaço que toca diz a palavra. Sem o tempo das palavras (a
 * voz do navegador), toca sem destaque.
 */
export function useReadAloud() {
  const audio = useAudio()
  const status = ref<ReadAloudStatus>('parado')
  const spoken = ref<SpokenRange | null>(null)

  /** O pedaço que está tocando e o arquivo dele. */
  let current: { piece: TextAudioPieceView; player: HTMLAudioElement } | null = null
  let frame = 0
  /** Muda a cada start()/stop(): o fim de uma leitura antiga não mexe na nova. */
  let session = 0

  function show(word: SpokenWord | null) {
    const now = spoken.value
    if (word?.start === now?.start && word?.end === now?.end) return
    spoken.value = word ? { start: word.start, end: word.end } : null
  }

  function tick() {
    frame = 0
    if (status.value === 'parado') return
    const player = current?.player
    show(current && player && !player.ended ? wordAt(current.piece.words, player.currentTime) : null)
    frame = requestAnimationFrame(tick)
  }

  function reset() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    current = null
    status.value = 'parado'
    spoken.value = null
  }

  async function start(textId: number, body: string, adapter: LanguageAdapter): Promise<PlayResult> {
    stop()
    const mine = ++session
    status.value = 'tocando'
    frame = requestAnimationFrame(tick)

    const result = await audio.playText(textId, body, adapter, {
      onPiece: (piece, player) => {
        if (mine === session) current = { piece, player }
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
    spoken: readonly(spoken),
    start,
    pause,
    resume,
    stop,
    notice: audio.notice,
  }
}
