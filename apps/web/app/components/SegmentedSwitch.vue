<script setup lang="ts" generic="T extends string">
// O seletor em pílula do protótipo (.theme): usado para o idioma e para o tema.
defineProps<{
  options: { value: T, label: string }[]
  label: string
}>()

const model = defineModel<T>({ required: true })
</script>

<template>
  <div class="switch" role="group" :aria-label="label">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :class="{ on: option.value === model }"
      :aria-pressed="option.value === model"
      @click="model = option.value"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.switch { display: flex; gap: 3px; padding: 3px; border: 1px solid var(--nevoa); border-radius: 999px; }
.switch button {
  flex: 1; height: 26px; border: 0; border-radius: 999px; background: none; color: var(--fumaca);
  font-family: inherit; font-size: 0.7188rem; cursor: pointer; transition: .15s;
}
.switch button.on { background: var(--tinta); color: var(--papel); }

@media (max-width: 780px) {
  .switch { flex-direction: column; }
}
</style>
