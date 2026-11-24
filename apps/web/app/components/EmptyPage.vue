<script setup lang="ts">
// Tela ainda vazia: cada item do menu ganha a sua em uma etapa do plano.
defineProps<{ title: string }>()

const preferences = usePreferencesStore()
</script>

<template>
  <section>
    <PageHead :label="preferences.languageLabel" :title="title">
      Esta tela ainda está vazia. Ela chega em uma das próximas etapas.
    </PageHead>
  </section>
</template>
