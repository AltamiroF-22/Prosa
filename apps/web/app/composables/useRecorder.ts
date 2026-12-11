/** Gravação mais longa que isso para sozinha (quando quem chama não diz outro limite). */
export const MAX_RECORDING_MS = 12_000

/** Uma gravação em andamento: `done` dá o link dela quando para, ou null se foi descartada. */
export interface Take {
  done: Promise<string | null>
}

/**
 * Gravar a voz da pessoa pelo microfone. A gravação fica nesta aba (um
 * blob local, `url` e `blob`); só quem chama decide mandá-la a algum lugar
 * (a resposta falada da revisão manda para transcrever). Uma gravação nova
 * troca a anterior; o link antigo é liberado.
 */
export function useRecorder() {
  const recording = ref(false)
  const url = ref<string | null>(null)
  /** O arquivo da última gravação e quanto ela durou, em ms. */
  const blob = shallowRef<Blob | null>(null)
  const durationMs = ref(0)
  let active: { recorder: MediaRecorder; discard: boolean } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Muda a cada start()/cancel(): um microfone que chega atrasado não grava. */
  let attempt = 0

  function clear() {
    if (url.value) URL.revokeObjectURL(url.value)
    url.value = null
    blob.value = null
    durationMs.value = 0
  }

  /**
   * Começa a gravar; para sozinha em `maxMs`. Null quando não há microfone
   * (sem permissão, sem aparelho ou navegador sem gravação).
   */
  async function start(maxMs = MAX_RECORDING_MS): Promise<Take | null> {
    cancel()
    const mine = attempt
    let stream: MediaStream
    let recorder: MediaRecorder
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (mine !== attempt) {
        for (const track of stream.getTracks()) track.stop()
        return null
      }
      recorder = new MediaRecorder(stream)
    } catch {
      return null
    }

    const entry = { recorder, discard: false }
    const chunks: Blob[] = []
    active = entry
    recording.value = true
    let startedAt = Date.now()
    const done = new Promise<string | null>((resolve) => {
      recorder.ondataavailable = (event) => chunks.push(event.data)
      recorder.onstop = () => {
        const took = Date.now() - startedAt
        for (const track of stream.getTracks()) track.stop()
        if (active === entry) {
          active = null
          recording.value = false
          clearTimeout(timer)
        }
        if (entry.discard) return resolve(null)
        clear()
        blob.value = new Blob(chunks, { type: recorder.mimeType })
        durationMs.value = took
        url.value = URL.createObjectURL(blob.value)
        resolve(url.value)
      }
    })
    recorder.start()
    startedAt = Date.now()
    timer = setTimeout(() => {
      if (active === entry) recorder.stop()
    }, maxMs)
    return { done }
  }

  /** Para a gravação em andamento e fica com ela. */
  function stop() {
    if (active && active.recorder.state !== 'inactive') active.recorder.stop()
  }

  /** Para e joga fora a gravação em andamento (a anterior, se havia, continua). */
  function cancel() {
    attempt++
    const entry = active
    if (!entry) return
    entry.discard = true
    active = null
    recording.value = false
    clearTimeout(timer)
    if (entry.recorder.state !== 'inactive') entry.recorder.stop()
  }

  onScopeDispose(() => {
    cancel()
    clear()
  })

  return {
    recording: readonly(recording),
    url: readonly(url),
    blob: readonly(blob),
    durationMs: readonly(durationMs),
    start,
    stop,
    cancel,
    clear,
  }
}
