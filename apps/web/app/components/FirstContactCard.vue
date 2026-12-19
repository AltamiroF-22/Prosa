<script setup lang="ts">
import type { ReviewItem } from '@prosa/shared'
import type { SpokenRange } from '~/composables/useReadAloud'

/**
 * O primeiro contato com a frase nova (VUL-52, andaime `primeiro_contato`):
 * antes de pedir qualquer coisa, a frase aparece inteira, com a palavra em
 * destaque, a tradução e o som. Tocar numa palavra ouve só ela (não conta
 * como ajuda). A leitura (pinyin ou IPA) fica escondida até a pessoa pedir:
 * conta como ajuda, porque a meta é largar a leitura o quanto antes. A
 * pessoa copia a frase (ou repete em voz alta): ainda é produção, com apoio.
 * Não passa pela IA nem pelo FSRS; quem manda e decide o resto é a página
 * (o mesmo campo, a mesma fala e o mesmo som da Revisão).
 */
const props = defineProps<{
  item: ReviewItem
  /** O locale do idioma (lang da frase e do campo). */
  locale: string
  /** O nome da leitura do idioma ("pinyin", "IPA"). */
  readingLabel: string
  /** A pessoa pediu a leitura: aparece sobre cada palavra. */
  showReading: boolean
  /** A palavra falada na frase, enquanto ela toca. */
  spoken: SpokenRange | null
  /** O que a pessoa mandou e não bateu com a frase (o diff aparece até ela mudar). */
  missed: string | null
  canSpeak: boolean
  recording: boolean
  /** O campo ainda tem o que o app entendeu da fala. */
  heard: boolean
}>()
const typed = defineModel<string>({ required: true })
const emit = defineEmits<{
  listen: [text: string, options: { slow: boolean; word?: boolean }]
  /** Pediu a leitura (conta como ajuda). */
  reveal: []
}>()

const sentence = computed(() => props.item.sentence.text)

interface Piece {
  text: string
  start: number
  end: number
  /** É uma palavra (tocar ouve só ela); senão, espaço ou pontuação. */
  word: boolean
  reading: string | null
}

/** A frase em pedaços: as palavras (do servidor) e o que fica entre elas. */
const pieces = computed<Piece[]>(() => {
  const text = sentence.value
  const out: Piece[] = []
  let cursor = 0
  for (const word of props.item.words ?? []) {
    if (word.start < cursor) continue
    if (word.start > cursor) {
      out.push({ text: text.slice(cursor, word.start), start: cursor, end: word.start, word: false, reading: null })
    }
    out.push({ text: text.slice(word.start, word.end), start: word.start, end: word.end, word: true, reading: word.reading })
    cursor = word.end
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), start: cursor, end: text.length, word: false, reading: null })
  return out
})
/** Alguma palavra tem leitura no dicionário (senão, não há o que pedir). */
const hasReading = computed(() => (props.item.words ?? []).some((word) => word.reading))

const overlaps = (piece: Piece, range: { start: number; end: number } | null) =>
  range !== null && range.start < piece.end && range.end > piece.start
const isTerm = (piece: Piece) =>
  piece.word && props.item.sentence.start >= 0 && overlaps(piece, props.item.sentence)

/** Não bateu: o que ficou diferente no que se escreveu (vermelho) e o que faltou (verde). Não há "seguir assim". */
const diff = computed(() => {
  const missed = props.missed
  if (!missed || typed.value.trim() !== missed) return null
  return answerDiff(missed, sentence.value, props.locale)
})
</script>

<template>
  <div class="first" data-testid="rev-first">
    <p class="sent main" :class="{ reading: showReading }" :lang="locale" data-testid="rev-prompt">
      <template v-for="piece in pieces" :key="piece.start">
        <button
          v-if="piece.word"
          type="button"
          class="w"
          :class="{ term: isTerm(piece), fala: overlaps(piece, spoken) }"
          :title="`Ouvir só “${piece.text}”`"
          :data-testid="isTerm(piece) ? 'rev-term' : 'rev-word'"
          @click="emit('listen', piece.text, { slow: false, word: true })"
        >
          <ruby v-if="showReading">{{ piece.text }}<rt>{{ piece.reading ?? '' }}</rt></ruby>
          <template v-else>{{ piece.text }}</template>
        </button>
        <span v-else :class="{ fala: overlaps(piece, spoken) }">{{ piece.text }}</span>
      </template>
    </p>
    <p class="how">
      Toque numa palavra para ouvir só ela.
    </p>
    <p v-if="item.translation" class="pt" lang="pt-BR" data-testid="rev-first-translation">
      {{ item.translation }}
    </p>
    <p v-else-if="item.sense?.gloss" class="pt" data-testid="rev-first-translation">
      <b :lang="locale">{{ item.lexeme.term }}</b>: <span :lang="locale">{{ item.sense.gloss }}</span>
    </p>

    <div class="acts">
      <ListenPair label="Ouvir a frase" @play="(slow) => emit('listen', sentence, { slow })" />
      <ListenPair label="Ouvir a palavra" @play="(slow) => emit('listen', item.lexeme.term, { slow, word: true })" />
      <UButton
        v-if="hasReading && !showReading"
        size="sm"
        variant="ghost"
        data-testid="rev-first-reveal"
        @click="emit('reveal')"
      >
        Mostrar {{ readingLabel }}
      </UButton>
      <span v-if="hasReading && !showReading" class="faint">conta como ajuda: o objetivo é largar o {{ readingLabel }}</span>
    </div>

    <div class="tf">
      <label for="rev-in">{{ canSpeak ? 'Copie a frase (ou repita em voz alta)' : 'Copie a frase' }}</label>
      <input
        id="rev-in"
        v-model="typed"
        type="text"
        autocomplete="off"
        spellcheck="false"
        :lang="locale"
        :placeholder="canSpeak ? 'escreva vendo a frase, ou fale' : 'escreva vendo a frase'"
      >
      <p v-if="recording" class="heard live" aria-live="polite">
        <span class="dot" aria-hidden="true" /> Gravando… repita a frase e solte o espaço (ou aperte Parar).
      </p>
      <p v-else-if="heard && !diff" class="heard" aria-live="polite">
        É o que o app entendeu. Se não foi isso, fale de novo.
      </p>
      <div v-if="diff" class="miss" data-testid="rev-first-miss" aria-live="polite">
        <p class="mute">
          <template v-if="heard">
            O app entendeu outra coisa nas partes marcadas. Ouça a frase e fale de novo.
          </template>
          <template v-else>
            Ficou diferente da frase. Corrija as partes marcadas: só segue igual a ela.
          </template>
        </p>
        <div class="tf-out wrong" :lang="locale">
          <template v-for="(piece, at) in diff.typed" :key="`t${at}`">
            <mark v-if="piece.changed" class="bad">{{ piece.text }}</mark>
            <span v-else>{{ piece.text }}</span>
          </template>
        </div>
        <div class="tf-out" :lang="locale">
          <template v-for="(piece, at) in diff.corrected" :key="`c${at}`">
            <mark v-if="piece.changed" class="good">{{ piece.text }}</mark>
            <span v-else>{{ piece.text }}</span>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sent.main {
  font-size: clamp(1.35rem, 1.7vw, 2rem); line-height: 1.35; margin-top: 4px; color: var(--tinta); letter-spacing: -.02em;
}
/* cada palavra é um botão (ouvir só ela), com cara de texto */
.w {
  font: inherit; color: inherit; letter-spacing: inherit; background: none; border: 0; padding: 0;
  cursor: pointer; border-radius: 4px;
}
/* no hover, a palavra inteira fica roxa: dá para ver onde ela começa e acaba (no mandarim, sem espaço) */
.w:hover { background: var(--mk-fala); color: var(--mk-ink); }
.w:focus-visible { outline: 2px solid var(--tinta); outline-offset: 2px; }
.w.term { background: var(--mk-user); color: var(--mk-ink); padding: 0 .12em; font-weight: 500; }
/* a palavra que está tocando: o roxo pastel da fala, como no leitor */
.fala { background: var(--mk-fala); color: var(--mk-ink); border-radius: 4px; }
/* o roxo (hover e fala) ganha também do amarelo da palavra do card */
.w.term:hover, .w.fala { background: var(--mk-fala); }
/* com a leitura, a frase ganha folga para o pinyin (ou IPA) em cima */
.sent.main.reading { line-height: 2.1; }
.w rt { font-family: var(--font-mono); font-size: 0.45em; letter-spacing: 0; color: var(--fumaca); font-weight: 400; }
.how { margin-top: 6px; font-size: 0.75rem; color: var(--cinza); }
.faint { align-self: center; font-size: 0.75rem; color: var(--cinza); }
.pt { margin-top: 8px; font-size: 1rem; line-height: 1.5; color: var(--chumbo); }
.pt b { color: var(--tinta); font-weight: 500; }
.acts { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
.tf { margin-top: 18px; }
.tf label {
  display: block; font-family: var(--font-mono); font-size: 0.6562rem; letter-spacing: .12em;
  text-transform: uppercase; color: var(--cinza); margin-bottom: 8px;
}
.tf input {
  width: 100%; height: 3em; padding: 0 1em; border-radius: 12px; border: 1px solid var(--nevoa);
  background: var(--papel); color: var(--tinta); font-size: 0.9375rem; outline: none;
}
.tf input:focus { border-color: var(--tinta); }
.heard { margin-top: 8px; font-size: 0.8125rem; color: var(--fumaca); display: flex; align-items: center; gap: 8px; }
.heard .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mk-erro-forte); animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .3; } }
@media (prefers-reduced-motion: reduce) { .heard .dot { animation: none; } }
.miss { display: grid; gap: 8px; margin-top: 10px; font-size: 0.8125rem; }
.mute { color: var(--fumaca); }
.tf-out {
  padding: .75em 1em; border-radius: 12px; border: 1px solid var(--nevoa); background: var(--papel);
  font-size: .95rem; line-height: 1.5;
}
.tf-out.wrong { border-color: var(--mk-erro-forte); }
.tf-out mark { color: var(--mk-ink); border-radius: 4px; padding: 1px 3px; }
.tf-out mark.bad {
  background: var(--mk-erro); box-shadow: inset 0 -2px 0 var(--mk-erro-forte);
  text-decoration: line-through; text-decoration-color: rgb(0 0 0 / .4);
}
.tf-out mark.good { background: var(--mk-verde); box-shadow: inset 0 -2px 0 var(--mk-verde-forte); }
</style>
