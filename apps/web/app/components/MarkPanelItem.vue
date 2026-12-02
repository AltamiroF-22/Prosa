<script setup lang="ts">
import type { HelpKind, LanguageAdapter, MarkView, RevealResult } from '@prosa/shared'

/**
 * Uma marca no painel lateral do leitor. A leitura (IPA ou pinyin) e a
 * tradução ficam escondidas: o primeiro pedido busca na API e soma um em
 * help_reveals do card; depois disso, mostrar e esconder não conta de novo.
 * A definição no próprio idioma (inglês explicado em inglês) aparece direto.
 */
const props = defineProps<{
  mark: MarkView
  adapter: LanguageAdapter
}>()

const reading = useReadingApi()
const audio = useAudio()
const toast = useToast()

const revealed = reactive<Partial<Record<HelpKind, RevealResult>>>({})
const open = reactive<Record<HelpKind, boolean>>({ reading: false, translation: false })
const busy = ref<HelpKind | null>(null)

const readingLabel = computed(() =>
  props.adapter.readingSystem === 'pinyin' ? 'pinyin' : 'pronúncia (IPA)'
)
const translationLabel = computed(() =>
  props.mark.lexeme.definitions.length > 0
    ? 'ainda não sacou? ver em português'
    : 'ainda não sacou? ver significado'
)

async function toggle(what: HelpKind) {
  if (revealed[what]) {
    open[what] = !open[what]
    return
  }
  busy.value = what
  try {
    revealed[what] = await reading.reveal(props.mark.card.id, what)
    open[what] = true
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    busy.value = null
  }
}

async function listen(slow = false) {
  // palavra solta: a gravação humana, se houver; senão o áudio gerado, e por
  // último a voz do navegador. Um trecho vai direto ao áudio gerado.
  const { term, kind } = props.mark.lexeme
  const result =
    kind === 'phrase'
      ? await audio.play(term, props.adapter, { slow })
      : await audio.playWord(term, props.adapter, { slow })
  const message = audio.notice(props.adapter, result)
  if (message) toast.add({ title: message, color: 'neutral' })
}
</script>

<template>
  <article class="mark-item" :class="{ 'is-phr': mark.lexeme.kind === 'phrase' }">
    <div class="kind">
      {{ mark.lexeme.kind === 'phrase' ? 'Trecho' : 'Palavra' }}
      <span v-if="mark.lexeme.isOwn" class="own">· fora do dicionário</span>
    </div>
    <div class="term" :lang="adapter.locale">
      {{ mark.lexeme.term }}
    </div>

    <ol v-if="mark.lexeme.definitions.length" class="def">
      <li v-for="definition in mark.lexeme.definitions" :key="definition">
        {{ definition }}
      </li>
    </ol>

    <div class="help">
      <template v-if="mark.lexeme.hasReading">
        <button
          type="button"
          class="toggle"
          :disabled="busy === 'reading'"
          @click="toggle('reading')"
        >
          {{ open.reading ? `esconder ${readingLabel}` : `ver ${readingLabel}` }}
        </button>
        <div v-if="open.reading && revealed.reading" class="revealed">
          <b v-for="item in revealed.reading.readings" :key="item.reading">{{ item.reading }}</b>
        </div>
      </template>
      <span v-else class="none">sem {{ readingLabel }} no dicionário</span>

      <template v-if="mark.lexeme.hasTranslation">
        <button
          type="button"
          class="toggle"
          :disabled="busy === 'translation'"
          @click="toggle('translation')"
        >
          {{ open.translation ? 'esconder o significado' : translationLabel }}
        </button>
        <div v-if="open.translation && revealed.translation" class="revealed">
          <p v-for="item in revealed.translation.translations" :key="item.definition">
            <b>{{ item.definition }}</b>
          </p>
        </div>
      </template>
      <span v-else class="none">sem tradução no dicionário ainda</span>
    </div>

    <div class="ctx" :lang="adapter.locale">
      {{ mark.occurrence.sentence }}
    </div>

    <div class="acts">
      <UButton size="sm" @click="listen()">
        Ouvir
      </UButton>
      <UButton size="sm" variant="outline" @click="listen(true)">
        Devagar
      </UButton>
    </div>
  </article>
</template>

<style scoped>
/* Painel do protótipo (.mark-item, .def, .pt-toggle, .pt, .ctx) */
.mark-item {
  border: 1px solid var(--nevoa); border-radius: 12px; padding: 14px 15px; margin-bottom: 8px;
  background: var(--sup);
}
.mark-item.is-phr { border-left: 2px solid var(--chumbo); }
.kind {
  font-family: var(--font-mono); font-size: 0.5938rem; letter-spacing: .12em; text-transform: uppercase;
  color: var(--cinza); margin-bottom: 5px;
}
.own { letter-spacing: .06em; }
.term { font-weight: 500; font-size: 1rem; letter-spacing: -.02em; }
.term:lang(zh) { font-size: 1.9rem; line-height: 1.2; }
.def { margin: 11px 0 0; padding-left: 1.1em; font-size: 0.8438rem; line-height: 1.55; color: var(--tinta); }
.def li + li { margin-top: 4px; }
.help { display: flex; flex-direction: column; align-items: flex-start; }
.toggle {
  margin-top: 11px; background: none; border: 0; padding: 0; font-family: var(--font-mono);
  font-size: 0.6562rem; letter-spacing: .06em; color: var(--cinza); cursor: pointer;
  text-decoration: underline; text-underline-offset: 3px;
}
.toggle:hover { color: var(--tinta); }
.toggle:disabled { opacity: .5; cursor: wait; }
.none { margin-top: 11px; font-family: var(--font-mono); font-size: 0.6562rem; color: var(--cinza); }
.revealed {
  margin-top: 9px; padding: 9px 11px; background: var(--papel); border: 1px solid var(--nevoa);
  border-radius: 9px; font-size: 0.8125rem; color: var(--fumaca); align-self: stretch;
  display: flex; flex-direction: column; gap: 4px;
}
.revealed b { color: var(--tinta); font-weight: 500; }
.ctx {
  font-size: 0.7812rem; color: var(--fumaca); margin-top: 10px; padding-top: 10px;
  border-top: 1px solid var(--nevoa); line-height: 1.5;
}
.ctx:lang(zh) { font-size: 1rem; }
.acts { display: flex; gap: 6px; margin-top: 13px; flex-wrap: wrap; }
</style>
