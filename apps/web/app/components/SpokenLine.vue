<script setup lang="ts">
import type { SpokenRange } from '~/composables/useReadAloud'

/**
 * Uma frase com a palavra falada em roxo pastel (`--mk-fala`), como no
 * leitor. A frase pode vir em pedaços que já têm a própria marca (a palavra
 * do card em negrito, o que a correção pôs em verde): a palavra falada é
 * pintada por dentro deles, sem tirar a marca.
 */
export interface SpokenPart {
  text: string
  tag?: 'span' | 'b' | 'mark'
  class?: string
  testid?: string
}

const props = defineProps<{
  text: string
  /** A palavra falada, em caracteres de `text`; null quando nada toca. */
  spoken: SpokenRange | null
  /** Os pedaços de `text`, em ordem; sem eles, um só. */
  parts?: SpokenPart[]
}>()

const pieces = computed(() => {
  const parts = props.parts ?? [{ text: props.text }]
  const spoken = props.spoken
  let at = 0
  return parts.map((part) => {
    const start = at
    at += part.text.length
    if (!spoken || spoken.end <= start || spoken.start >= at) {
      return { part, segments: [{ text: part.text, fala: false }] }
    }
    const from = Math.max(spoken.start, start) - start
    const to = Math.min(spoken.end, at) - start
    const segments = [
      { text: part.text.slice(0, from), fala: false },
      { text: part.text.slice(from, to), fala: true },
      { text: part.text.slice(to), fala: false },
    ].filter((segment) => segment.text)
    return { part, segments }
  })
})
</script>

<template>
  <template v-for="(piece, at) in pieces" :key="at">
    <component :is="piece.part.tag ?? 'span'" :class="piece.part.class" :data-testid="piece.part.testid">
      <template v-for="(segment, n) in piece.segments" :key="n">
        <span v-if="segment.fala" class="fala" data-testid="spoken-word">{{ segment.text }}</span>
        <span v-else>{{ segment.text }}</span>
      </template>
    </component>
  </template>
</template>

<style scoped>
/* a palavra falada: o mesmo roxo pastel do leitor */
.fala {
  background: var(--mk-fala); color: var(--mk-ink); border-radius: 3px;
  box-shadow: -.18em 0 0 var(--mk-fala), .18em 0 0 var(--mk-fala);
}
</style>
