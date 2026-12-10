<script setup lang="ts">
/**
 * "Ouvir" e "devagar" lado a lado, para uma frase: o mesmo arquivo, o
 * devagar a 0,75 (`{ slow: true }` no useAudio). Quem toca é a página.
 */
defineProps<{ label: string }>()
const emit = defineEmits<{ play: [slow: boolean] }>()
</script>

<template>
  <UFieldGroup size="sm">
    <UButton variant="outline" icon="i-lucide-volume-2" @click="emit('play', false)">
      {{ label }}
    </UButton>
    <UButton variant="outline" :aria-label="`${label} devagar`" title="Devagar" @click="emit('play', true)">
      devagar
    </UButton>
  </UFieldGroup>
</template>
