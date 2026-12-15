import { FetchError } from 'ofetch'
import type { AudioUnavailable, LanguageCode, PronouncedWord } from '@prosa/shared'

/** Quanto dura, no máximo, a gravação de uma palavra só. */
export const WORD_TAKE_MS = 3500

export type PracticePhase = 'idle' | 'recording' | 'grading'

/**
 * Treinar uma palavra que saiu mal, ali mesmo (VUL-40): a pessoa diz a
 * palavra de novo e ganha a nota dela. É um shadowing curto: quem toca a
 * palavra certa antes é a tela. A gravação fica na aba e vai só para a
 * nota (em WAV), que a descarta. Não muda a data do card.
 */
export function useWordPractice() {
  const api = useSpeechApi()
  const recorder = useRecorder()
  const toast = useToast()

  const phase = ref<PracticePhase>('idle')
  /** A última nota, de qual palavra (`key`) ela é. */
  const result = shallowRef<{ key: string; word: PronouncedWord | null } | null>(null)
  /** Muda a cada reset(): uma nota que chega atrasada não vale. */
  let turn = 0

  /** Grava a palavra (até `stop()` ou WORD_TAKE_MS) e dá a nota. */
  async function practice(key: string, word: string, language: LanguageCode) {
    if (phase.value !== 'idle') return
    const mine = ++turn
    result.value = null
    phase.value = 'recording'
    const take = await recorder.start(WORD_TAKE_MS)
    if (mine !== turn) return
    if (!take) {
      phase.value = 'idle'
      toast.add({ title: 'Microfone indisponível. Confira a permissão do navegador.', color: 'error' })
      return
    }
    const url = await take.done
    const blob = recorder.blob.value
    if (mine !== turn) return
    if (!url || !blob) {
      phase.value = 'idle'
      return
    }
    phase.value = 'grading'
    try {
      const wav = await toWav16k(blob)
      const view = await api.pronounce(wav, language, recorder.durationMs.value, word)
      if (mine === turn) result.value = { key, word: view.words[0] ?? null }
    } catch (error) {
      if (mine !== turn) return
      const body =
        error instanceof FetchError ? (error.data as Partial<AudioUnavailable> | undefined) : undefined
      toast.add({ title: body?.message ?? 'Não deu para dar a nota agora.', color: 'error' })
    } finally {
      if (mine === turn) phase.value = 'idle'
    }
  }

  /** Para de gravar e manda para a nota. */
  function stop() {
    if (phase.value === 'recording') recorder.stop()
  }

  /** Outra palavra ou outro card: joga fora a gravação e a nota. */
  function reset() {
    turn++
    recorder.cancel()
    recorder.clear()
    result.value = null
    phase.value = 'idle'
  }

  return {
    phase: readonly(phase),
    result: computed(() => result.value),
    practice,
    stop,
    reset,
  }
}
