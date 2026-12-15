import { FetchError } from 'ofetch'
import {
  MAX_SPEECH_MS,
  type AudioErrorCode,
  type AudioUnavailable,
  type LanguageCode,
  type PronunciationView,
} from '@prosa/shared'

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
 *
 * Com nota de pronúncia no servidor (VUL-40), a mesma gravação vai depois,
 * em WAV, para a nota de cada palavra do que o app entendeu
 * (`pronunciation`). Ela chega sem pressa (a pessoa ainda vai conferir) e
 * é só retorno: não muda a data. O WAV fica na aba (`wavUrl`) para ouvir
 * só a palavra da pessoa.
 */
export function useSpokenAnswer() {
  const api = useSpeechApi()
  const recorder = useRecorder()
  const toast = useToast()

  const available = ref(false)
  /** Há nota de pronúncia no servidor (e ela não desistiu nesta página). */
  const canGrade = ref(false)
  const phase = ref<SpokenPhase>('idle')
  /** A nota de pronúncia da última gravação, enquanto ela vale (até o próximo card). */
  const pronunciation = shallowRef<PronunciationView | null>(null)
  const grading = ref(false)
  /** Por que a nota não veio (só um aviso: a revisão segue sem ela). */
  const gradeError = ref<string | null>(null)
  /** A gravação em WAV 16 kHz (toca a palavra da pessoa: o WAV deixa pular para ela). */
  const wavUrl = ref<string | null>(null)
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
      const settings = await api.settings()
      available.value = settings.available
      canGrade.value = settings.pronunciation ?? false
    } catch {
      available.value = false
      canGrade.value = false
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
      if (canGrade.value) void grade(mine, blob, language, recorder.durationMs.value, heard.value)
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

  /** A nota de cada palavra de `text`, a partir da mesma gravação. */
  async function grade(
    mine: number,
    recording: Blob,
    language: LanguageCode,
    durationMs: number,
    text: string
  ) {
    grading.value = true
    gradeError.value = null
    try {
      const wav = await toWav16k(recording)
      if (mine !== turn) return
      setWav(wav)
      const view = await api.pronounce(wav, language, durationMs, text)
      if (mine === turn) pronunciation.value = view
    } catch (error) {
      if (mine !== turn) return
      const body = error instanceof FetchError ? (error.data as Partial<AudioUnavailable> | undefined) : undefined
      if (body?.code && GIVE_UP.includes(body.code)) canGrade.value = false
      gradeError.value = body?.message ?? 'Não deu para dar a nota de pronúncia agora.'
    } finally {
      if (mine === turn) grading.value = false
    }
  }

  function setWav(wav: Blob | null) {
    if (wavUrl.value) URL.revokeObjectURL(wavUrl.value)
    wavUrl.value = wav ? URL.createObjectURL(wav) : null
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
    pronunciation.value = null
    grading.value = false
    gradeError.value = null
    setWav(null)
  }

  onScopeDispose(() => setWav(null))

  return {
    available: readonly(available),
    phase: readonly(phase),
    heard: readonly(heard),
    /** A gravação, só nesta aba, para ouvir depois de conferir. */
    url: recorder.url,
    canGrade: readonly(canGrade),
    pronunciation: computed(() => pronunciation.value),
    grading: readonly(grading),
    gradeError: readonly(gradeError),
    wavUrl: readonly(wavUrl),
    load,
    record,
    stop,
    reset,
  }
}
