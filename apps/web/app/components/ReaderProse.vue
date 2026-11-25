<script setup lang="ts">
import type { AnalyzedToken, TextMark } from '@prosa/shared'

/**
 * O texto no leitor, do jeito que foi colado (quebras de linha e espaços
 * preservados). Clique numa palavra = marca a palavra; arrastar sobre
 * várias = marca o trecho. Funciona com mouse e com toque.
 *
 * Cores do protótipo: marcada por você, alvo do treino, onde travou;
 * dominada fica sem cor. Trechos marcados ganham a faixa de "marcada".
 */
const props = defineProps<{
  tokens: AnalyzedToken[]
  marks: TextMark[]
  locale: string
}>()

const emit = defineEmits<{
  mark: [range: { start: number; end: number }]
  dominated: []
}>()

const selection = reactive({ active: false, from: -1, to: -1 })

const low = computed(() => Math.min(selection.from, selection.to))
const high = computed(() => Math.max(selection.from, selection.to))

/** Índices (em tokens) cobertos por um trecho marcado. */
const inPhrase = computed(() => {
  const covered = new Set<number>()
  const phrases = props.marks.filter((mark) => mark.kind === 'phrase')
  props.tokens.forEach((token, index) => {
    if (
      token.isWord &&
      phrases.some((mark) => token.start >= mark.start && token.end <= mark.end)
    ) {
      covered.add(index)
    }
  })
  return covered
})

function classes(token: AnalyzedToken, index: number) {
  return {
    [token.state ?? '']: token.state !== null,
    phr: token.state === null && inPhrase.value.has(index),
    sel: selection.active && index >= low.value && index <= high.value && token.isWord,
  }
}

function wordIndexAt(x: number, y: number): number | null {
  const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-i]')
  return element ? Number(element.dataset.i) : null
}

function start(event: PointerEvent, index: number) {
  if (event.button !== 0) return
  event.preventDefault()
  Object.assign(selection, { active: true, from: index, to: index })
}

function move(event: PointerEvent) {
  if (!selection.active) return
  const index = wordIndexAt(event.clientX, event.clientY)
  if (index !== null) selection.to = index
}

function finish() {
  if (!selection.active) return
  selection.active = false
  const first = props.tokens[low.value]
  const last = props.tokens[high.value]
  if (!first || !last) return

  if (low.value === high.value && first.state === 'dom') {
    emit('dominated')
    return
  }
  emit('mark', { start: first.start, end: last.end })
}

onMounted(() => {
  document.addEventListener('pointermove', move)
  document.addEventListener('pointerup', finish)
  document.addEventListener('pointercancel', finish)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointermove', move)
  document.removeEventListener('pointerup', finish)
  document.removeEventListener('pointercancel', finish)
})
</script>

<template>
  <!-- Um span por token, cada um numa linha só: com white-space: pre-wrap,
       qualquer espaço a mais no template apareceria no meio do texto. -->
  <div class="prose" :lang="locale">
    <span v-for="(token, index) in tokens" :key="token.start" :class="token.isWord ? ['w', classes(token, index)] : undefined" :data-i="token.isWord ? index : undefined" @pointerdown="token.isWord && start($event, index)">{{ token.text }}</span>
  </div>
</template>

<style scoped>
/* Leitor do protótipo (.prose e as marcas w.user, w.alvo, w.trava, w.dom, w.phr) */
.prose {
  font-size: clamp(1rem, 1.15vw, 1.3rem); line-height: 1.78; max-width: 62ch;
  white-space: pre-wrap; overflow-wrap: anywhere;
  user-select: none; -webkit-user-select: none; touch-action: pan-y;
}
.prose:lang(zh) { font-size: clamp(1.5rem, 1.9vw, 2.1rem); line-height: 2.1; letter-spacing: .05em; max-width: 24em; }

.w { cursor: pointer; transition: background .12s; border-radius: 2px; }
.prose:lang(zh) .w { padding: .08em 0; }

/* o box-shadow preenche o espaço entre palavras vizinhas marcadas */
.w:hover, .w.sel { background: var(--mk-sel); box-shadow: -.22em 0 0 var(--mk-sel), .22em 0 0 var(--mk-sel); }

.w.user, .w.phr {
  background: var(--mk-user); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-user), .22em 0 0 var(--mk-user);
  text-decoration: underline dotted 1px; text-decoration-color: var(--mk-ink); text-underline-offset: 3px;
}
.w.alvo {
  background: var(--mk-alvo); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-alvo), .22em 0 0 var(--mk-alvo);
  text-decoration: underline solid 2px; text-decoration-color: var(--mk-ink); text-underline-offset: 3px;
}
.w.trava {
  background: var(--mk-trava); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-trava), .22em 0 0 var(--mk-trava);
  text-decoration: underline dashed 1px; text-decoration-color: var(--mk-ink); text-underline-offset: 3px;
}
/* já dominada: sem cor */
.w.dom { color: inherit; }
.w.sel { color: inherit; }
</style>
