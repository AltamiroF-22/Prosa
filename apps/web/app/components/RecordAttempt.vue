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

const audio = useAudio()
const recorder = useRecorder()
const toast = useToast()
const recording = recorder.recording
const url = recorder.url

async function toggle() {
  if (recording.value) {
    recorder.stop()
    return
  }
  audio.stop()
  const take = await recorder.start()
  if (!take) {
    toast.add({ title: 'Microfone indisponível. Confira a permissão do navegador.', color: 'error' })
  }
}

function playMine() {
  if (url.value) void audio.playLocal(url.value)
}

async function playReference() {
  const result = await audio.play(props.reference, props.adapter)
  const message = audio.notice(props.adapter, result)
  if (message) toast.add({ title: message, color: 'neutral' })
}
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
