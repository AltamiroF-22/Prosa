<script setup lang="ts">
// Tela ainda vazia: cada item do menu ganha a sua em uma etapa do plano.
defineProps<{ title: string }>()
</script>

<template>
  <section>
    <p class="empty-page">
      {{ title }}: esta tela ainda está vazia. Ela chega em uma das próximas etapas.
    </p>
  </section>
</template>

<style scoped>
.empty-page { color: var(--fumaca); font-size: 0.875rem; padding-top: 8px; }
</style>
