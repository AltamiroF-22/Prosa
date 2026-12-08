<script setup lang="ts">
import type { AnalyzedToken, TextMark } from '@prosa/shared'

/**
 * O texto no leitor, do jeito que foi colado (quebras de linha e espaços
 * preservados). Clique numa palavra = marca a palavra; arrastar sobre
 * várias = marca o trecho; Esc cancela um arrastar no meio. Clique numa
 * marca já feita abre o painel dela. Funciona com mouse e com toque.
 *
 * Cores do protótipo, pelo card do sentido marcado neste texto: marcada
 * por você, alvo do treino, onde travou. Não existe "dominada" por
 * palavra: palavra sem marca aqui, mas com card de algum sentido, ganha só
 * um sublinhado leve e neutro. Trechos marcados ganham a faixa de
 * "marcada"; marca esperando a análise do sentido pulsa de leve.
 *
 * Durante o "Ouvir tudo", a palavra falada (`spoken`) ganha um fundo verde
 * pastel, e o texto rola para ela não sair da tela. Numa palavra marcada,
 * o verde cobre a cor da marca só enquanto ela é falada; o sublinhado da
 * marca continua.
 */
const props = defineProps<{
  tokens: AnalyzedToken[]
  marks: TextMark[]
  locale: string
  spoken?: { start: number; end: number } | null
}>()

const emit = defineEmits<{
  mark: [range: { start: number; end: number }]
  open: [markId: number]
}>()

const STUDIED_TITLE = 'Você já estudou um sentido desta palavra'

const selection = reactive({ active: false, from: -1, to: -1 })

const low = computed(() => Math.min(selection.from, selection.to))
const high = computed(() => Math.max(selection.from, selection.to))

/** Para cada token coberto por um trecho marcado, a marca do trecho. */
const phraseOf = computed(() => {
  const covered = new Map<number, number>()
  const phrases = props.marks.filter((mark) => mark.kind === 'phrase')
  props.tokens.forEach((token, index) => {
    const phrase = token.isWord
      ? phrases.find((mark) => token.start >= mark.start && token.end <= mark.end)
      : undefined
    if (phrase) covered.set(index, phrase.id)
  })
  return covered
})

const analyzing = computed(
  () => new Set(props.marks.filter((mark) => mark.status === 'analisando').map((mark) => mark.id))
)

function classes(token: AnalyzedToken, index: number) {
  const ownMark = token.markId !== null
  const phrase = phraseOf.value.get(index)
  const state = token.state === 'estudada' && phrase !== undefined ? null : token.state
  return {
    [state ?? '']: state !== null,
    phr: !ownMark && phrase !== undefined,
    pend: analyzing.value.has(token.markId ?? phrase ?? -1),
    sel: selection.active && index >= low.value && index <= high.value && token.isWord,
    fala: isSpoken(token),
  }
}

function isSpoken(token: AnalyzedToken) {
  const spoken = props.spoken
  return !!spoken && token.start < spoken.end && token.end > spoken.start
}

/* ---------- a palavra falada não sai da tela ---------- */
const root = ref<HTMLElement | null>(null)
/** Margem, em px, do topo e do pé da tela: a palavra passou dela, o texto rola. */
const SCROLL_MARGIN = 96

watch(
  () => props.spoken,
  (spoken) => {
    if (!spoken) return
    const element = root.value?.querySelector<HTMLElement>('.w.fala')
    if (!element) return
    const rect = element.getBoundingClientRect()
    if (rect.top >= SCROLL_MARGIN && rect.bottom <= window.innerHeight - SCROLL_MARGIN) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    element.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  },
  { flush: 'post' }
)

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

  // clique numa marca já feita: abre o painel dela
  if (low.value === high.value) {
    const markId = first.markId ?? phraseOf.value.get(low.value)
    if (markId !== undefined && markId !== null) {
      emit('open', markId)
      return
    }
  }
  emit('mark', { start: first.start, end: last.end })
}

/** Esc cancela um arrastar no meio, sem marcar nada. */
function cancel(event: KeyboardEvent) {
  if (event.key === 'Escape' && selection.active) selection.active = false
}

onMounted(() => {
  document.addEventListener('pointermove', move)
  document.addEventListener('pointerup', finish)
  document.addEventListener('pointercancel', finish)
  document.addEventListener('keydown', cancel)
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', cancel)
  document.removeEventListener('pointermove', move)
  document.removeEventListener('pointerup', finish)
  document.removeEventListener('pointercancel', finish)
})
</script>

<template>
  <!-- Um span por token, cada um numa linha só: com white-space: pre-wrap,
       qualquer espaço a mais no template apareceria no meio do texto. -->
  <div ref="root" class="prose" :lang="locale">
    <span v-for="(token, index) in tokens" :key="token.start" :class="token.isWord ? ['w', classes(token, index)] : undefined" :data-i="token.isWord ? index : undefined" :title="token.state === 'estudada' ? STUDIED_TITLE : undefined" @pointerdown="token.isWord && start($event, index)">{{ token.text }}</span>
  </div>
</template>

<style scoped>
/* Leitor do protótipo (.prose e as marcas w.user, w.alvo, w.trava, w.phr) */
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
/* já estudou um sentido desta palavra (sem marca aqui): só um sublinhado leve e neutro */
.w.estudada {
  text-decoration: underline solid 1px; text-decoration-color: var(--cinza); text-underline-offset: 4px;
}
/* esperando a análise do sentido */
.w.pend { animation: pend 1.4s ease-in-out infinite; }
@keyframes pend { 50% { opacity: .55; } }
@media (prefers-reduced-motion: reduce) { .w.pend { animation: none; opacity: .7; } }
.w.sel { color: inherit; }

/* a palavra falada no "Ouvir tudo": verde pastel, que só cobre a cor da marca enquanto é falada */
.w.fala {
  background: var(--mk-fala); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-fala), .22em 0 0 var(--mk-fala);
}
</style>
