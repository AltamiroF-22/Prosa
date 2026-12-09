<script setup lang="ts">
/**
 * Cabeçalho de tela, numa linha só para sobrar tela ao conteúdo: o rótulo,
 * o título e, à direita, o slot aside (ex.: a posição na fila). O texto que
 * explica a tela (slot padrão) fica atrás do "?", sob pedido.
 */
defineProps<{
  label: string
  title: string
}>()

const slots = useSlots()
</script>

<template>
  <header class="head">
    <div class="title">
      <span class="lbl">{{ label }}</span>
      <h1>{{ title }}</h1>
      <UPopover v-if="slots.default" :content="{ side: 'bottom', align: 'start' }">
        <button type="button" class="about" aria-label="Sobre esta tela" title="Sobre esta tela">
          ?
        </button>
        <template #content>
          <p class="about-text">
            <slot />
          </p>
        </template>
      </UPopover>
    </div>
    <div v-if="slots.aside" class="aside">
      <slot name="aside" />
    </div>
  </header>
</template>

<style scoped>
.head {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding-bottom: 10px; margin-bottom: 18px; border-bottom: 1px solid var(--nevoa);
}
.title { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
.title h1 {
  font-size: clamp(1.25rem, 1.3vw, 1.6rem); white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis;
}
.title .lbl { flex: 0 0 auto; }
.about {
  align-self: center; flex: 0 0 auto; width: 20px; height: 20px; border-radius: 50%;
  border: 1px solid var(--nevoa); background: none; color: var(--fumaca); cursor: pointer;
  font-family: var(--font-mono); font-size: 0.6875rem; line-height: 1;
}
.about:hover, .about[data-state='open'] { border-color: var(--tinta); color: var(--tinta); }
.about-text {
  max-width: 44ch; padding: 12px 14px; font-size: 0.8125rem; line-height: 1.55; color: var(--chumbo);
}
.aside { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
</style>
