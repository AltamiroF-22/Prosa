<script setup lang="ts">
import type { ReaderBubbleState } from '~/utils/readerBubble'

/**
 * O conteúdo do balão junto da palavra (o `UPopover` fica no ReaderProse,
 * que sabe onde a palavra está):
 * - a definição (VUL-19): os sentidos com a classe gramatical; sem
 *   definição, diz por quê e oferece traduzir. Daqui dá para marcar;
 * - a tradução (VUL-22): a palavra no sentido da frase, ou a frase inteira.
 *
 * Nada aqui grava sozinho: marcar e traduzir são pedidos da pessoa.
 */
const props = defineProps<{
  bubble: ReaderBubbleState
  locale: string
  /** Uma palavra só (não um trecho). */
  single: boolean
  /** A marca da palavra, quando ela já está marcada aqui. */
  markId: number | null
}>()

const emit = defineEmits<{
  close: []
  mark: []
  open: [markId: number]
  translate: []
}>()

/** WordNet: n, v, a (e s, adjetivo satélite), r. */
const PART_OF_SPEECH: Record<string, string> = {
  n: 'substantivo',
  v: 'verbo',
  a: 'adjetivo',
  s: 'adjetivo',
  r: 'advérbio',
}
const partOfSpeech = (code: string) => PART_OF_SPEECH[code] ?? code

const what = computed(() => (props.single ? 'esta palavra' : 'este trecho'))

const title = computed(() => (props.bubble.kind === 'definicao' ? 'Definição' : props.bubble.title))
</script>

<template>
  <div
    class="bubble"
    aria-live="polite"
    :data-testid="bubble.kind === 'definicao' ? 'definition' : 'translation'"
  >
    <div class="top">
      <span class="lbl">{{ title }}</span>
      <UButton
        size="xs"
        variant="ghost"
        color="neutral"
        icon="i-lucide-x"
        :aria-label="bubble.kind === 'definicao' ? 'Fechar a definição' : 'Fechar a tradução'"
        @click="emit('close')"
      />
    </div>

    <!-- a definição do dicionário -->
    <template v-if="bubble.kind === 'definicao'">
      <template v-if="bubble.view">
        <p class="term" :lang="locale">
          {{ bubble.view.term.text }}
        </p>
        <ol v-if="bubble.view.senses.length" class="senses" :lang="locale">
          <li v-for="(sense, index) in bubble.view.senses" :key="index">
            <span v-if="sense.partOfSpeech" class="pos" lang="pt-BR">{{ partOfSpeech(sense.partOfSpeech) }}</span>
            {{ sense.gloss }}
          </li>
        </ol>
        <p v-else-if="bubble.view.lexeme" class="none">
          O dicionário tem {{ what }}, mas sem definição: o WordNet só define substantivos, verbos, adjetivos e advérbios (palavras como “the”, “of”, “that” ficam de fora).
        </p>
        <p v-else class="none">
          O dicionário não tem {{ what }}.
        </p>
      </template>
      <p v-else class="pending">
        Procurando no dicionário…
      </p>
      <div class="actions">
        <UButton
          v-if="bubble.view && bubble.view.senses.length === 0"
          size="xs"
          variant="ghost"
          @click="emit('translate')"
        >
          {{ single ? 'Traduzir a palavra' : 'Traduzir o trecho' }}
        </UButton>
        <UButton v-if="markId !== null" size="xs" variant="outline" @click="emit('open', markId)">
          Abrir o painel
        </UButton>
        <UButton v-else size="xs" variant="outline" @click="emit('mark')">
          Marcar para estudar
        </UButton>
      </div>
    </template>

    <!-- a tradução da palavra (no sentido da frase) -->
    <template v-else-if="bubble.scope === 'palavra' && bubble.view">
      <p class="term">
        <span :lang="locale">{{ bubble.view.term.text }}</span>
        <span class="arrow" aria-hidden="true">→</span>
        <span class="translated" lang="pt-BR">{{ bubble.view.translation }}</span>
      </p>
      <p class="original" :lang="locale">
        {{ bubble.view.sentence.text }}
      </p>
    </template>

    <!-- a tradução da frase -->
    <template v-else-if="bubble.scope === 'frase' && bubble.view">
      <p class="original" :lang="locale">
        {{ bubble.view.sentence.text }}
      </p>
      <p class="translated" lang="pt-BR">
        {{ bubble.view.translation }}
      </p>
    </template>

    <p v-else class="pending">
      Traduzindo…
    </p>
  </div>
</template>

<style scoped>
.bubble { padding: 10px 14px 12px; }
.top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
.term { font-size: 1rem; font-weight: 500; line-height: 1.4; letter-spacing: -.01em; margin-bottom: 8px; }
.term:lang(zh), .term :lang(zh) { font-size: 1.4rem; }
.term .arrow { color: var(--cinza); margin: 0 6px; font-weight: 400; }
.term .translated { margin-top: 0; font-size: 1rem; }
.senses {
  list-style: decimal; padding-left: 1.2em; max-height: 16rem; overflow-y: auto;
  font-size: 0.8125rem; line-height: 1.5; color: var(--tinta);
}
.senses li + li { margin-top: 5px; }
.pos { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--fumaca); margin-right: 4px; }
.none { font-size: 0.8125rem; line-height: 1.5; color: var(--fumaca); }
.original { font-size: 0.7812rem; line-height: 1.5; color: var(--fumaca); }
.original:lang(zh) { font-size: 1rem; }
.translated { margin-top: 8px; font-size: 0.875rem; line-height: 1.55; color: var(--tinta); }
.pending { font-size: 0.7812rem; color: var(--cinza); animation: pend 1.4s ease-in-out infinite; }
@keyframes pend { 50% { opacity: .5; } }
@media (prefers-reduced-motion: reduce) { .pending { animation: none; } }
.actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 12px; }
</style>
