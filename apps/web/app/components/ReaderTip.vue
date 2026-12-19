<script setup lang="ts">
/**
 * Uma dica dos primeiros passos (VUL-51), na própria tela: curta, uma de cada
 * vez e fácil de pular. Fica por cima do livro, sem mudar a página.
 */
defineProps<{
  /** A frase da dica. */
  text: string
  /** Um link opcional ("Ir para a Revisão"). */
  link?: { label: string; to: string }
}>()

const emit = defineEmits<{
  /** "Entendi": esta dica não volta. */
  ok: []
  /** "Pular as dicas": nenhuma volta. */
  skip: []
}>()
</script>

<template>
  <div class="tip" role="status" aria-live="polite">
    <span class="lbl">Primeiros passos</span>
    <p>{{ text }}</p>
    <div class="actions">
      <UButton v-if="link" :to="link.to" size="xs" variant="outline" @click="emit('ok')">
        {{ link.label }}
      </UButton>
      <UButton size="xs" @click="emit('ok')">
        Entendi
      </UButton>
      <UButton size="xs" variant="ghost" color="neutral" class="skip" @click="emit('skip')">
        Pular as dicas
      </UButton>
    </div>
  </div>
</template>

<style scoped>
.tip {
  position: absolute; left: 50%; bottom: 52px; z-index: 20; transform: translateX(-50%);
  width: min(30rem, calc(100% - 32px)); padding: 14px 16px;
  background: var(--sup); border: 1px solid var(--tinta); border-radius: 12px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
}
.tip .lbl { display: block; margin-bottom: 4px; }
.tip p { font-size: 0.875rem; line-height: 1.5; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
.skip { margin-left: auto; }
</style>
