<script setup lang="ts">
import type { PronouncedWord, PronunciationLevel, PronunciationView } from '@prosa/shared'
import type { PracticePhase } from '~/composables/useWordPractice'

/**
 * A nota de pronúncia na tela (VUL-40): o que a pessoa disse, com cada
 * palavra pintada (bem, mais ou menos, precisa treinar). Clicar numa
 * palavra abre o que fazer com ela: ouvir a certa (gerada sozinha), ouvir
 * a sua, a dica do som e treinar só ela. Quem toca e grava é a página.
 */
const props = defineProps<{
  view: PronunciationView
  lang: string
  /** O treino da palavra aberta: a fase e a última nota (de qual palavra). */
  practicePhase: PracticePhase
  practiced: { key: string; word: PronouncedWord | null } | null
  /** Dá para ouvir a gravação da pessoa (o WAV está na aba). */
  canHearMine: boolean
}>()

const emit = defineEmits<{
  hearRight: [word: PronouncedWord]
  hearMine: [word: PronouncedWord]
  train: [word: PronouncedWord, key: string]
  stopTrain: []
  /** A palavra aberta mudou (o treino da anterior não vale mais). */
  select: []
}>()

const LEVEL_LABELS: Record<PronunciationLevel, string> = {
  bem: 'bem',
  mais_ou_menos: 'mais ou menos',
  treinar: 'precisa treinar',
}

/** A palavra aberta (pela posição na lista). */
const open = ref<number | null>(null)
const selected = computed(() => (open.value === null ? null : (props.view.words[open.value] ?? null)))
const keyOf = (at: number) => `${props.view.text}#${at}`

/** O texto em pedaços: as palavras avaliadas no lugar delas e o resto entre elas. */
const parts = computed(() => {
  const out: ({ text: string } | { text: string; at: number; word: PronouncedWord })[] = []
  let cursor = 0
  const placed = props.view.words
    .map((word, at) => ({ word, at }))
    .filter(({ word }) => word.start >= 0)
    .sort((a, b) => a.word.start - b.word.start)
  for (const { word, at } of placed) {
    if (word.start < cursor) continue
    if (word.start > cursor) out.push({ text: props.view.text.slice(cursor, word.start) })
    out.push({ text: props.view.text.slice(word.start, word.end), at, word })
    cursor = word.end
  }
  if (cursor < props.view.text.length) out.push({ text: props.view.text.slice(cursor) })
  return out
})
/** As palavras que o provedor avaliou, mas que não estão no texto (ex.: "2" dito "two"). */
const loose = computed(() =>
  props.view.words.map((word, at) => ({ word, at })).filter(({ word }) => word.start < 0)
)
const weak = computed(() => props.view.words.filter((word) => word.level !== 'bem').length)

function toggle(at: number) {
  if (open.value === at) {
    open.value = null
    emit('select')
    return
  }
  open.value = at
  emit('select')
  const word = props.view.words[at]
  // abrir uma palavra fraca já toca a certa
  if (word && word.level !== 'bem') emit('hearRight', word)
}

watch(
  () => props.view,
  () => (open.value = null)
)

const practicedHere = computed(() =>
  open.value !== null && props.practiced?.key === keyOf(open.value) ? props.practiced : null
)
</script>

<template>
  <div class="pron" data-testid="rev-pronunciation">
    <p class="line" :lang="lang">
      <template v-for="(part, index) in parts" :key="index">
        <button
          v-if="'word' in part"
          type="button"
          class="pw"
          :class="[`pw-${part.word.level}`, { open: open === part.at }]"
          :aria-label="`${part.text}: ${LEVEL_LABELS[part.word.level]}`"
          :aria-expanded="open === part.at"
          :data-level="part.word.level"
          @click="toggle(part.at)"
        >
          {{ part.text }}
        </button>
        <span v-else>{{ part.text }}</span>
      </template>
      <template v-for="{ word, at } in loose" :key="`loose-${at}`">
        {{ ' ' }}<button
          type="button"
          class="pw loose"
          :class="[`pw-${word.level}`, { open: open === at }]"
          :aria-label="`${word.word}: ${LEVEL_LABELS[word.level]}`"
          :aria-expanded="open === at"
          :data-level="word.level"
          @click="toggle(at)"
        >
          {{ word.word }}
        </button>
      </template>
    </p>
    <p class="legend">
      <span><i class="sw pw-bem" /> bem</span>
      <span><i class="sw pw-mais_ou_menos" /> mais ou menos</span>
      <span><i class="sw pw-treinar" /> precisa treinar</span>
      <span class="sum">
        nota {{ view.score }}
        · {{ weak === 0 ? 'todas saíram bem' : `toque numa palavra para ouvir e treinar` }}
      </span>
    </p>

    <div v-if="selected && open !== null" class="word-panel" data-testid="rev-pron-word" aria-live="polite">
      <p class="head">
        <b :lang="lang">{{ selected.word }}</b>
        <span class="lvl" :class="`pw-${selected.level}`">{{ LEVEL_LABELS[selected.level] }}</span>
        <span class="score">{{ selected.score }}</span>
      </p>
      <p v-if="selected.sound" class="sound" data-testid="rev-pron-tip">
        <template v-if="selected.sound.tip">
          O som <b>{{ selected.sound.label }}</b> de <b :lang="lang">{{ selected.word }}</b>:
          {{ selected.sound.tip }}
        </template>
        <template v-else>
          Um som de <b :lang="lang">{{ selected.word }}</b> saiu fraco. Ouça a certa e compare.
        </template>
      </p>
      <div class="acts">
        <UButton size="xs" variant="outline" icon="i-lucide-volume-2" data-testid="rev-pron-right" @click="emit('hearRight', selected)">
          Ouvir a certa
        </UButton>
        <UButton
          v-if="canHearMine && selected.durationMs > 0"
          size="xs"
          variant="outline"
          icon="i-lucide-audio-lines"
          data-testid="rev-pron-mine"
          @click="emit('hearMine', selected)"
        >
          Ouvir você
        </UButton>
        <UButton
          v-if="practicePhase === 'recording'"
          size="xs"
          color="neutral"
          icon="i-lucide-square"
          data-testid="rev-pron-stop"
          @click="emit('stopTrain')"
        >
          Terminei
        </UButton>
        <UButton
          v-else
          size="xs"
          variant="ghost"
          icon="i-lucide-mic"
          :loading="practicePhase === 'grading'"
          data-testid="rev-pron-train"
          @click="emit('train', selected, keyOf(open))"
        >
          Treinar
        </UButton>
      </div>
      <p v-if="practicePhase === 'recording'" class="practice live">
        <span class="dot" aria-hidden="true" /> Gravando… diga <b :lang="lang">{{ selected.word }}</b>.
      </p>
      <p v-else-if="practicedHere" class="practice" data-testid="rev-pron-result">
        <template v-if="practicedHere.word">
          Agora:
          <span class="lvl" :class="`pw-${practicedHere.word.level}`">{{ LEVEL_LABELS[practicedHere.word.level] }}</span>
          <span class="score">{{ practicedHere.word.score }}</span>
          <template v-if="practicedHere.word.level === 'bem'">. Boa!</template>
          <template v-else>. Ouça a certa e tente de novo.</template>
        </template>
        <template v-else>
          Não deu para ouvir a palavra. Tente de novo, mais perto do microfone.
        </template>
      </p>
    </div>
  </div>
</template>

<style scoped>
.pron { margin-top: 6px; }
.line { font-size: .95rem; line-height: 1.9; }
/* cada palavra é um botão com a cor de como saiu: verde (bem), amarelo (mais ou menos), vermelho pastel (treinar) */
.pw {
  font: inherit; color: var(--mk-ink); border: 0; cursor: pointer; padding: 1px 3px; border-radius: 4px;
  background: var(--lvl); box-shadow: inset 0 -2px 0 var(--lvl-forte);
}
.pw:hover, .pw.open { outline: 2px solid var(--tinta); outline-offset: 1px; }
.pw:focus-visible { outline: 2px solid var(--tinta); outline-offset: 2px; }
.pw.loose { font-style: italic; }
.pw-bem { --lvl: var(--mk-verde); --lvl-forte: var(--mk-verde-forte); }
.pw-mais_ou_menos { --lvl: var(--mk-user); --lvl-forte: #EBCF7A; }
.pw-treinar { --lvl: var(--mk-erro); --lvl-forte: var(--mk-erro-forte); }
.legend {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin-top: 6px;
  font-family: var(--font-mono); font-size: 0.6562rem; color: var(--cinza);
}
.legend span { display: inline-flex; align-items: center; gap: 5px; }
.legend .sw { width: 10px; height: 10px; border-radius: 3px; background: var(--lvl); box-shadow: inset 0 -2px 0 var(--lvl-forte); }
.legend .sum { margin-left: auto; }
.word-panel {
  margin-top: 10px; padding: 12px 14px; border: 1px solid var(--nevoa); border-radius: 12px;
  background: var(--papel); font-size: 0.8438rem; line-height: 1.55; color: var(--chumbo);
}
.head { display: flex; align-items: baseline; gap: 8px; }
.head b { color: var(--tinta); font-size: 1rem; font-weight: 500; }
.lvl { color: var(--mk-ink); padding: 0 6px; border-radius: 999px; background: var(--lvl); font-size: 0.75rem; }
.score { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--cinza); }
.sound { margin-top: 6px; }
.sound b { color: var(--tinta); font-weight: 500; }
.acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.practice { margin-top: 8px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.practice .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mk-erro-forte); animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .3; } }
@media (prefers-reduced-motion: reduce) { .practice .dot { animation: none; } }
</style>
