<script setup lang="ts">
import { GLOSS_LANG_NAMES } from '@prosa/shared'
import type {
  HelpKind,
  LanguageAdapter,
  MarkView,
  RevealResult,
  SenseChoice,
  UnmarkResult,
} from '@prosa/shared'

/**
 * Uma marca no painel lateral do leitor.
 *
 * - O sentido neste texto: a definição no próprio idioma (inglês explicado
 *   em inglês) e a explicação em contexto aparecem direto; a tradução e a
 *   explicação em português vêm pelo "ver significado", que é contado.
 * - "Não é esse" lista os outros sentidos; sem análise, o usuário escolhe.
 *   A escolha dele sempre vence a da IA.
 * - A leitura (IPA ou pinyin) fica escondida: o primeiro pedido busca na API
 *   e soma um em help_reveals do card.
 */
const props = defineProps<{
  mark: MarkView
  adapter: LanguageAdapter
}>()

const emit = defineEmits<{
  updated: [mark: MarkView]
  replaced: [old: number, mark: MarkView]
  removed: [occurrenceId: number, result: UnmarkResult]
}>()

const reading = useReadingApi()
const audio = useAudio()
const toast = useToast()

const revealed = reactive<Partial<Record<HelpKind, RevealResult>>>({})
const open = reactive<Record<HelpKind, boolean>>({ reading: false, translation: false })
const busy = ref<string | null>(null)
const choices = ref<SenseChoice[] | null>(null)

const status = computed(() => props.mark.occurrence.status)
/** O sentido está sabido, ou a marca disse "já sei" e espera o sentido. */
const known = computed(() => props.mark.card.known || props.mark.occurrence.known)
const readingLabel = computed(() =>
  props.adapter.readingSystem === 'pinyin' ? 'pinyin' : 'pronúncia (IPA)'
)
const translationLabel = computed(() =>
  props.mark.sense?.gloss || props.mark.lexeme.definitions.length > 0
    ? 'ainda não sacou? ver em português'
    : 'ainda não sacou? ver significado'
)

async function run<T>(key: string, action: () => Promise<T>): Promise<T | undefined> {
  busy.value = key
  try {
    return await action()
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
    return undefined
  } finally {
    busy.value = null
  }
}

async function toggle(what: HelpKind) {
  if (revealed[what]) {
    open[what] = !open[what]
    return
  }
  const result = await run(what, () =>
    reading.reveal(props.mark.card.id, what, props.mark.occurrence.id)
  )
  if (result) {
    revealed[what] = result
    open[what] = true
  }
}

async function toggleChoices() {
  if (choices.value) {
    choices.value = null
    return
  }
  const list = await run('senses', () => reading.senses(props.mark.occurrence.id))
  if (list) choices.value = list
}

async function choose(senseId: number) {
  const updated = await run('choose', () => reading.chooseSense(props.mark.occurrence.id, senseId))
  if (updated) {
    choices.value = null
    // o sentido mudou: a leitura e a tradução reveladas eram do outro
    delete revealed.reading
    delete revealed.translation
    open.reading = false
    open.translation = false
    emit('updated', updated)
  }
}

async function acceptSuggestion() {
  const replaced = await run('suggestion', () =>
    reading.acceptSuggestion(props.mark.occurrence.id)
  )
  if (replaced) emit('replaced', props.mark.occurrence.id, replaced)
}

/**
 * "Já sei (neste sentido)" ou "voltar a estudar": vale para o sentido da
 * marca, e o card do sentido sai (ou volta) da fila, com o histórico.
 */
async function setKnown(known: boolean) {
  const updated = await run('known', () => reading.setKnown(props.mark.occurrence.id, known))
  if (updated) emit('updated', updated)
}

async function unmark() {
  const result = await run('unmark', () => reading.unmark(props.mark.occurrence.id))
  if (result) emit('removed', props.mark.occurrence.id, result)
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
    <p v-if="known" class="known">
      {{ mark.sense && mark.card.known ? 'já sei neste sentido · fora da fila' : 'já sei · esperando o sentido daqui' }}
    </p>

    <!-- o sentido neste texto -->
    <section class="sense" aria-live="polite">
      <template v-if="status === 'analisando'">
        <span class="lbl">sentido neste texto</span>
        <p class="pending">analisando o sentido…</p>
      </template>

      <template v-else-if="mark.sense">
        <span class="lbl">
          sentido neste texto
          <span class="who">· {{ mark.occurrence.senseChosenBy === 'usuario' ? 'escolhido por você' : 'pela IA' }}</span>
        </span>
        <p v-if="mark.sense.gloss" class="gloss">
          {{ mark.sense.gloss }}
        </p>
        <p v-else class="none">
          a tradução vem pelo “ver significado”
        </p>
        <p v-if="mark.analysis?.explanation" class="explain">
          {{ mark.analysis.explanation }}
        </p>
        <p v-if="mark.analysis?.dictionaryForm || mark.analysis?.register" class="meta">
          <span v-if="mark.analysis?.dictionaryForm && mark.analysis.dictionaryForm !== mark.lexeme.term" :lang="adapter.locale">
            forma de dicionário: {{ mark.analysis.dictionaryForm }}
          </span>
          <span v-if="mark.analysis?.register && mark.analysis.register !== 'neutro'">registro {{ mark.analysis.register }}</span>
        </p>
      </template>

      <template v-else>
        <span class="lbl">sentido a definir</span>
        <p class="none">
          {{ status === 'sem_analise' ? 'sem análise automática: escolha o sentido' : 'ainda sem sentido' }}
        </p>
      </template>

      <button
        v-if="status !== 'analisando'"
        type="button"
        class="toggle"
        :disabled="busy === 'senses'"
        @click="toggleChoices"
      >
        {{ choices ? 'fechar a lista' : mark.sense ? 'não é esse' : 'escolher o sentido' }}
      </button>

      <ul v-if="choices" class="choices">
        <li v-if="choices.length === 0" class="none">
          o dicionário não tem sentidos desta palavra
        </li>
        <li v-for="choice in choices" :key="choice.id">
          <button
            type="button"
            class="choice"
            :class="{ current: choice.current }"
            :disabled="choice.current || busy === 'choose'"
            @click="choose(choice.id)"
          >
            <span v-if="choice.partOfSpeech" class="pos">{{ choice.partOfSpeech }}</span>
            <span v-if="choice.reading" class="pos">{{ choice.reading }}</span>
            {{ choice.gloss ?? choice.translation }}
            <span v-if="choice.gloss && choice.translation" class="pt">· {{ choice.translation }}</span>
            <span v-if="choice.isOwn" class="pos">· criado para você</span>
          </button>
        </li>
      </ul>
    </section>

    <div v-if="mark.analysis?.suggestion" class="suggest">
      <span :lang="adapter.locale">Marcar “{{ mark.analysis.suggestion.text }}” inteiro?</span>
      <UButton size="xs" variant="outline" :loading="busy === 'suggestion'" @click="acceptSuggestion">
        Aceitar
      </UButton>
    </div>

    <ol v-if="!mark.sense && mark.lexeme.definitions.length" class="def">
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
          <p v-for="item in revealed.translation.translations" :key="item.lang + item.definition">
            <span v-if="item.lang !== 'pt'" class="pos">em {{ GLOSS_LANG_NAMES[item.lang] }}</span>
            <b v-if="item.lang === 'pt'">{{ item.definition }}</b>
            <template v-else>
              {{ item.definition }}
            </template>
          </p>
          <p v-if="revealed.translation.translations.length === 0 && revealed.translation.explanations.length === 0" class="none">
            o significado em português não veio agora; tente de novo daqui a pouco
          </p>
          <p v-for="item in revealed.translation.explanations" :key="item.text">
            {{ item.text }}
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
      <UButton
        size="sm"
        variant="outline"
        :loading="busy === 'known'"
        @click="setKnown(!known)"
      >
        {{ known ? 'Voltar a estudar' : 'Já sei' }}
      </UButton>
      <UButton size="sm" variant="ghost" class="unmark" :loading="busy === 'unmark'" @click="unmark">
        Desmarcar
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
.known { margin-top: 5px; font-family: var(--font-mono); font-size: 0.6562rem; letter-spacing: .04em; color: var(--fumaca); }

.sense { margin-top: 11px; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
.sense .lbl { font-size: 0.5938rem; }
.who { letter-spacing: .04em; text-transform: none; }
.gloss { font-size: 0.8438rem; line-height: 1.5; color: var(--tinta); }
.explain { font-size: 0.7812rem; line-height: 1.5; color: var(--fumaca); }
.meta { font-family: var(--font-mono); font-size: 0.6562rem; color: var(--cinza); display: flex; gap: 8px; flex-wrap: wrap; }
.pending { font-size: 0.7812rem; color: var(--cinza); animation: pend 1.4s ease-in-out infinite; }
@keyframes pend { 50% { opacity: .5; } }
@media (prefers-reduced-motion: reduce) { .pending { animation: none; } }

.choices { list-style: none; margin: 4px 0 0; padding: 0; align-self: stretch; display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow-y: auto; }
.choice {
  width: 100%; text-align: left; border: 1px solid var(--nevoa); border-radius: 8px; padding: 7px 9px;
  background: var(--papel); color: var(--tinta); font: inherit; font-size: 0.7812rem; line-height: 1.45; cursor: pointer;
}
.choice:hover:not(:disabled) { border-color: var(--chumbo); }
.choice.current { border-color: var(--tinta); cursor: default; }
.choice:disabled:not(.current) { opacity: .6; cursor: wait; }
.pos { font-family: var(--font-mono); font-size: 0.625rem; color: var(--cinza); margin-right: 4px; }

.suggest {
  margin-top: 11px; padding: 8px 10px; border: 1px dashed var(--nevoa); border-radius: 9px;
  display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.7812rem; color: var(--fumaca);
}

.def { margin: 11px 0 0; padding-left: 1.1em; font-size: 0.8438rem; line-height: 1.55; color: var(--tinta); }
.def li + li { margin-top: 4px; }
.help { display: flex; flex-direction: column; align-items: flex-start; }
.toggle {
  margin-top: 11px; background: none; border: 0; padding: 0; font-family: var(--font-mono);
  font-size: 0.6562rem; letter-spacing: .06em; color: var(--cinza); cursor: pointer;
  text-decoration: underline; text-underline-offset: 3px;
}
.sense .toggle { margin-top: 4px; }
.toggle:hover { color: var(--tinta); }
.toggle:disabled { opacity: .5; cursor: wait; }
.none { margin-top: 11px; font-family: var(--font-mono); font-size: 0.6562rem; color: var(--cinza); }
.sense .none { margin-top: 0; }
.revealed {
  margin-top: 9px; padding: 9px 11px; background: var(--papel); border: 1px solid var(--nevoa);
  border-radius: 9px; font-size: 0.8125rem; color: var(--fumaca); align-self: stretch;
  display: flex; flex-direction: column; gap: 4px;
}
.revealed b { color: var(--tinta); font-weight: 500; }
.choice .pt { color: var(--fumaca); }
.ctx {
  font-size: 0.7812rem; color: var(--fumaca); margin-top: 10px; padding-top: 10px;
  border-top: 1px solid var(--nevoa); line-height: 1.5;
}
.ctx:lang(zh) { font-size: 1rem; }
.acts { display: flex; gap: 6px; margin-top: 13px; flex-wrap: wrap; }
.unmark { margin-left: auto; }
</style>
