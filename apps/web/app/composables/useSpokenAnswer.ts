import { FetchError } from 'ofetch'
import { MAX_SPEECH_MS, type AudioErrorCode, type AudioUnavailable, type LanguageCode } from '@prosa/shared'

/**
 * Sem estes, falar não vai dar certo tão cedo: o botão some até a página
 * ser aberta de novo (a resposta volta a ser escrita).
 */
const GIVE_UP: readonly AudioErrorCode[] = [
  'nao_configurado',
  'chave_invalida',
  'sem_credito',
  'limite_usuario',
  'teto_mensal',
]

export type SpokenPhase = 'idle' | 'recording' | 'transcribing'

/**
 * Responder falando (VUL-38): grava pelo microfone, manda ao servidor, que
 * transcreve e descarta a gravação, e devolve o que o app entendeu. A
 * gravação fica nesta aba (`url`) para a pessoa ouvir depois de conferir.
 *
 * Só aparece (`available`) com microfone no navegador e transcrição no
 * servidor (a chave do usuário ou a do app, dentro do limite).
 */
export function useSpokenAnswer() {
  const api = useSpeechApi()
  const recorder = useRecorder()
  const toast = useToast()

  const available = ref(false)
  const phase = ref<SpokenPhase>('idle')
  /** O que o app entendeu da última gravação; null: nada falado neste card. */
  const heard = ref<string | null>(null)
  /** Muda a cada reset(): uma transcrição que chega atrasada não vale. */
  let turn = 0
  /** Pediram para parar antes de o microfone abrir (soltaram o espaço logo). */
  let stopAsked = false

  const supported = () =>
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)

  async function load() {
    if (!supported()) return
    try {
      available.value = (await api.settings()).available
    } catch {
      available.value = false
    }
  }

  /**
   * Grava até `stop()` (ou o máximo) e transcreve. Devolve o que o app
   * entendeu, ou null (sem microfone, erro, ou o card mudou no meio).
   */
  async function record(language: LanguageCode): Promise<string | null> {
    if (phase.value !== 'idle' || !available.value) return null
    const mine = ++turn
    stopAsked = false
    phase.value = 'recording'
    const take = await recorder.start(MAX_SPEECH_MS)
    if (mine !== turn) return null
    if (!take) {
      phase.value = 'idle'
      toast.add({ title: 'Microfone indisponível. Confira a permissão do navegador.', color: 'error' })
      return null
    }
    if (stopAsked) recorder.stop()
    const url = await take.done
    if (mine !== turn) return null
    const blob = recorder.blob.value
    if (!url || !blob) {
      phase.value = 'idle'
      return null
    }

    phase.value = 'transcribing'
    try {
      const { text } = await api.transcribe(blob, language, recorder.durationMs.value)
      if (mine !== turn) return null
      if (!text.trim()) {
        toast.add({ title: 'Não deu para entender nada. Fale de novo, mais perto do microfone.' })
        return null
      }
      heard.value = text.trim()
      return heard.value
    } catch (error) {
      if (mine !== turn) return null
      const body = error instanceof FetchError ? (error.data as Partial<AudioUnavailable> | undefined) : undefined
      if (body?.code && GIVE_UP.includes(body.code)) available.value = false
      toast.add({ title: body?.message ?? apiErrorMessage(error), color: 'error' })
      return null
    } finally {
      if (mine === turn) phase.value = 'idle'
    }
  }

  /** Para de gravar e transcreve o que foi dito. */
  function stop() {
    if (phase.value !== 'recording') return
    stopAsked = true
    recorder.stop()
  }

  /** Outro card: joga fora a gravação e o que foi entendido. */
  function reset() {
    turn++
    stopAsked = false
    recorder.cancel()
    recorder.clear()
    heard.value = null
    phase.value = 'idle'
  }

  return {
    available: readonly(available),
    phase: readonly(phase),
    heard: readonly(heard),
    /** A gravação, só nesta aba, para ouvir depois de conferir. */
    url: recorder.url,
    load,
    record,
    stop,
    reset,
  }
}
