<script setup lang="ts">
import type { LanguageAdapter } from '@prosa/shared'

/**
 * Gravar a própria tentativa e ouvir ao lado da referência. A gravação
 * fica só nesta aba (um blob local): nada vai para o servidor.
 */
const props = defineProps<{
  /** O que a pessoa tenta dizer (a referência do exercício ou a palavra). */
  reference: string
  adapter: LanguageAdapter
}>()

/** Gravação mais longa que isso para sozinha. */
const MAX_MS = 12_000

const audio = useAudio()
const toast = useToast()
const recording = ref(false)
const url = ref<string | null>(null)
let recorder: MediaRecorder | null = null
let timer: ReturnType<typeof setTimeout> | null = null

async function toggle() {
  if (recorder) {
    recorder.stop()
    return
  }
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    toast.add({ title: 'Microfone indisponível. Confira a permissão do navegador.', color: 'error' })
    return
  }
  audio.stop()
  const chunks: Blob[] = []
  const current = new MediaRecorder(stream)
  recorder = current
  recording.value = true
  current.ondataavailable = (event) => chunks.push(event.data)
  current.onstop = () => {
    for (const track of stream.getTracks()) track.stop()
    if (timer) clearTimeout(timer)
    recorder = null
    recording.value = false
    if (url.value) URL.revokeObjectURL(url.value)
    url.value = URL.createObjectURL(new Blob(chunks, { type: current.mimeType }))
  }
  current.start()
  timer = setTimeout(() => {
    if (recorder === current) current.stop()
  }, MAX_MS)
}

function playMine() {
  if (!url.value) return
  audio.stop()
  void new Audio(url.value).play()
}

async function playReference() {
  const result = await audio.play(props.reference, props.adapter)
  const message = audio.notice(props.adapter, result)
  if (message) toast.add({ title: message, color: 'neutral' })
}

onBeforeUnmount(() => {
  if (recorder) recorder.stop()
  if (url.value) URL.revokeObjectURL(url.value)
})
</script>

<template>
  <div class="record">
    <UButton size="sm" variant="outline" @click="toggle">
      {{ recording ? 'Parar gravação' : url ? 'Gravar de novo' : 'Gravar tentativa' }}
    </UButton>
    <template v-if="url">
      <UButton size="sm" variant="outline" @click="playMine">
        Você
      </UButton>
      <UButton size="sm" variant="outline" @click="playReference">
        Referência
      </UButton>
      <span class="lbl">a gravação fica só nesta aba</span>
    </template>
  </div>
</template>

<style scoped>
.record { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
</style>
