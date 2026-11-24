<script setup lang="ts">
// Cabeçalho de tela do protótipo (.head).
defineProps<{
  label: string
  title: string
}>()
</script>

<template>
  <header class="head">
    <div>
      <span class="lbl">{{ label }}</span>
      <h1>{{ title }}</h1>
      <p><slot /></p>
    </div>
  </header>
</template>

<style scoped>
.head {
  display: flex; align-items: flex-end; justify-content: space-between; gap: 24px;
  padding-bottom: 18px; margin-bottom: 26px; border-bottom: 1px solid var(--nevoa);
}
.head .lbl { display: block; margin-bottom: 9px; }
.head p { color: var(--fumaca); margin-top: 7px; max-width: 58ch; }
</style>
