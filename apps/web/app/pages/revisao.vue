<script setup lang="ts">
import {
  EXERCISE_BLANK,
  getLanguageAdapter,
  STEP_LABELS,
  type ExerciseView,
  type ReviewAnswer,
  type ReviewItem,
} from '@prosa/shared'

useHead({ title: 'Revisão — Prosa' })

/**
 * A fila do dia: uma por idioma, misturando os baralhos. Cada card pede o
 * exercício do degrau dele (o servidor monta, com a IA ou com a frase de
 * origem). A pessoa confere, vira e diz como saiu: limpo, travei ou não
 * lembrei. Quem decide a data e o degrau é o motor, no servidor.
 */
const preferences = usePreferencesStore()
const reading = useReadingApi()
const audio = useAudio()
const toast = useToast()

const adapter = computed(() => getLanguageAdapter(preferences.language))

/** Quantos cards à frente pedir o exercício de uma vez. */
const AHEAD = 5

const items = ref<ReviewItem[]>([])
const index = ref(0)
const loading = ref(true)
const error = ref('')
const answers = ref<ReviewAnswer[]>([])

/** O exercício de cada card: undefined = ainda vindo; null = falhou. */
const exercises = reactive(new Map<number, ExerciseView | null>())
const requested = new Set<number>()

const flipped = ref(false)
const typed = ref('')
const helpUsed = ref(false)
const help = ref<string | null>(null)
const busy = ref<'answer' | 'help' | null>(null)
let startedAt = Date.now()

const item = computed(() => items.value[index.value] ?? null)
const exercise = computed(() => (item.value ? exercises.get(item.value.card.id) : undefined))
const done = computed(() => !loading.value && !error.value && index.value >= items.value.length)
/** Exercício com resposta para escrever (tudo menos reconhecer). */
const asks = computed(() => !!exercise.value && exercise.value.kind !== 'reconhecer')
const hideTerm = computed(() => !!exercise.value?.hideTerm && !flipped.value)
const matches = computed(() => {
  const reference = exercise.value?.reference
  if (!reference) return null
  return adapter.value.matchesAnswer(reference, typed.value)
})
const parts = computed(() => (item.value?.sentence ? splitSentence(item.value.sentence) : null))
const realLife = computed(() => (item.value ? adapter.value.realLifeUrl(item.value.lexeme.term) : null))
/** Com ajuda, "saiu limpo" conta como "travei": o intervalo mostrado acompanha. */
const intervalOf = (answer: ReviewAnswer) => {
  const intervals = item.value!.intervals
  return helpUsed.value && answer === 'limpo' ? intervals.travei : intervals[answer]
}
const clean = computed(() => answers.value.filter((answer) => answer === 'limpo').length)

async function load() {
  loading.value = true
  error.value = ''
  exercises.clear()
  requested.clear()
  try {
    const view = await reading.review(preferences.language)
    items.value = view.items
    index.value = 0
    answers.value = []
    resetCard()
    await ensure(0)
  } catch (cause) {
    error.value = apiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

/** Pede o exercício dos próximos cards que ainda não foram pedidos. */
async function ensure(from: number) {
  const ids = items.value
    .slice(from, from + AHEAD)
    .map((entry) => entry.card.id)
    .filter((id) => !requested.has(id))
  if (ids.length === 0) return
  for (const id of ids) requested.add(id)
  try {
    for (const { cardId, exercise } of await reading.exercises(ids)) {
      exercises.set(cardId, exercise)
    }
  } catch {
    for (const id of ids) {
      requested.delete(id)
      exercises.set(id, null)
    }
  }
}

function retry() {
  if (!item.value) return
  exercises.delete(item.value.card.id)
  void ensure(index.value)
}

function resetCard() {
  flipped.value = false
  typed.value = ''
  helpUsed.value = false
  help.value = null
  startedAt = Date.now()
}

function flip() {
  if (!item.value || !exercise.value || flipped.value) return
  flipped.value = true
}

async function answer(value: ReviewAnswer) {
  const current = item.value
  if (!current || !flipped.value || busy.value) return
  busy.value = 'answer'
  try {
    await reading.answer(current.card.id, {
      answer: value,
      typed: asks.value && typed.value.trim() ? typed.value.trim() : null,
      helpUsed: helpUsed.value,
      elapsedMs: Date.now() - startedAt,
    })
    toast.add({ title: waitMessage(intervalOf(value)) })
    answers.value.push(value)
    index.value++
    resetCard()
    // o seguinte já costuma estar pronto; pede mais à frente
    void ensure(index.value)
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    busy.value = null
  }
}

/** Ajuda antes de virar: conta no card, e "saiu limpo" passa a valer "travei". */
async function askHelp(what: 'translation' | 'reading') {
  const current = item.value
  if (!current || busy.value) return
  busy.value = 'help'
  try {
    const result = await reading.reveal(current.card.id, what)
    helpUsed.value = true
    const texts =
      what === 'reading'
        ? result.readings.map((entry) => entry.reading)
        : [
            ...result.translations.map((entry) => entry.definition),
            ...result.explanations.map((entry) => entry.text),
          ]
    help.value = texts.length > 0 ? texts.join(' · ') : 'Nada no dicionário para este card.'
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    busy.value = null
  }
}

async function listen(text: string, options: { slow?: boolean; word?: boolean } = {}) {
  const result = options.word
    ? await audio.playWord(text, adapter.value, { slow: options.slow })
    : await audio.play(text, adapter.value, { slow: options.slow })
  const message = audio.notice(adapter.value, result)
  if (message) toast.add({ title: message, color: 'neutral' })
}

function onKey(event: KeyboardEvent) {
  if (!item.value || busy.value) return
  if (event.key === 'Enter' && !flipped.value) {
    // Enter no meio de uma composição (pinyin → caractere) é do teclado, não da tela
    if (event.isComposing) return
    event.preventDefault()
    flip()
    return
  }
  const button = REVIEW_BUTTONS.find((entry) => entry.key === event.key)
  if (flipped.value && button) {
    event.preventDefault()
    void answer(button.answer)
  }
}

// o campo de resposta já vem com o cursor, como no protótipo
watch([index, exercise, flipped], async () => {
  await nextTick()
  if (!flipped.value) document.querySelector<HTMLInputElement>('#rev-in')?.focus()
})

onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  audio.stop()
})

watch(() => preferences.language, load, { immediate: true })
</script>

<template>
  <section>
    <PageHead label="Revisão" title="Fila do dia">
      Fila única por idioma, misturando todos os baralhos. Cada card no seu degrau da escada. Sem
      teto — vai até você parar.
      <template #aside>
        <span v-if="items.length > 0" class="chip" data-testid="rev-pos">
          {{ Math.min(index + 1, items.length) }} / {{ items.length }}
        </span>
      </template>
    </PageHead>

    <div class="rev-wrap">
      <p v-if="error" role="alert" class="text-sm text-error">
        {{ error }}
      </p>
      <p v-else-if="loading" class="text-fumaca">
        Montando a fila…
      </p>

      <div v-else-if="items.length === 0" class="empty">
        Nada para revisar em {{ adapter.label }} agora.<br>
        <NuxtLink to="/fontes" class="text-tinta underline underline-offset-4">
          Leia um texto e marque o que quer estudar
        </NuxtLink>
      </div>

      <div v-else-if="done" class="rev-done">
        <div class="lbl">
          Fila encerrada
        </div>
        <h2>{{ items.length }} de {{ items.length }}</h2>
        <p class="mute">
          {{ clean }} {{ clean === 1 ? 'saiu limpa' : 'saíram limpas' }}. As outras voltam antes.
        </p>
        <p class="mute">
          O que você não lembrou volta ainda hoje, em minutos.
        </p>
        <UButton class="again" @click="load">
          Ver se voltou algum card
        </UButton>
      </div>

      <template v-else-if="item">
        <article class="rev-card" :data-card="item.card.id">
          <div class="top">
            <span class="chip">
              {{ lexemeKindLabel(item.lexeme.kind) }} · {{ item.sense?.gloss ?? 'sentido a definir' }}
            </span>
            <span class="degrau">degrau {{ item.card.step }} · {{ STEP_LABELS[item.card.step].toLowerCase() }}</span>
          </div>

          <div class="term" :lang="adapter.locale" data-testid="rev-term">
            <span v-if="hideTerm" class="faint">？</span>
            <template v-else>
              {{ item.lexeme.term }}
            </template>
          </div>
          <div v-if="flipped && item.reading" class="ipa">
            {{ item.reading }}
          </div>

          <p v-if="exercise === undefined" class="faint wait">
            Preparando o exercício…
          </p>
          <div v-else-if="exercise === null" class="wait">
            <p class="faint">
              Não deu para preparar o exercício.
            </p>
            <UButton size="sm" variant="outline" @click="retry">
              Tentar de novo
            </UButton>
          </div>

          <!-- Reconhecer: a palavra na frase de origem -->
          <template v-else-if="exercise.kind === 'reconhecer'">
            <p v-if="parts" class="sent" :lang="adapter.locale">
              {{ parts.before }}<b>{{ flipped ? parts.term : EXERCISE_BLANK }}</b>{{ parts.after }}
            </p>
            <div v-if="!flipped" class="acts">
              <UButton size="sm" variant="outline" @click="listen(item.lexeme.term, { word: true })">
                Ouvir a palavra
              </UButton>
            </div>
            <p v-if="!flipped" class="faint note">
              {{ exercise.prompt }}
            </p>
            <p v-else class="faint mono note">
              frase de fonte real · do seu texto
            </p>
          </template>

          <!-- Os exercícios com resposta escrita -->
          <template v-else>
            <p v-if="exercise.kind !== 'ditado' || !flipped" class="sent" :lang="exercise.kind === 'ditado' || exercise.kind === 'traducao' ? 'pt-BR' : adapter.locale">
              {{ exercise.prompt }}
            </p>
            <div v-if="exercise.audio && !flipped" class="acts">
              <UButton size="sm" @click="listen(exercise.audio)">
                Ouvir
              </UButton>
              <UButton size="sm" variant="outline" @click="listen(exercise.audio, { slow: true })">
                Devagar
              </UButton>
            </div>

            <div v-if="!flipped" class="tf">
              <label for="rev-in">{{ exercise.instruction }}</label>
              <input
                id="rev-in"
                v-model="typed"
                type="text"
                autocomplete="off"
                spellcheck="false"
                :lang="adapter.locale"
                placeholder="digite aqui"
              >
            </div>
            <div v-else class="tf">
              <label>Você escreveu</label>
              <div
                class="tf-out"
                :class="{ ok: matches === true, no: matches === false }"
                :lang="adapter.locale"
                data-testid="rev-typed"
              >
                <template v-if="typed.trim()">
                  {{ typed.trim() }}
                </template>
                <span v-else class="faint">— nada digitado —</span>
              </div>
              <template v-if="exercise.reference">
                <label class="ref">Referência</label>
                <div class="tf-out ok" :lang="adapter.locale" data-testid="rev-reference">
                  {{ exercise.reference }}
                </div>
                <div class="acts">
                  <UButton size="sm" variant="outline" @click="listen(exercise.reference)">
                    Ouvir a referência
                  </UButton>
                </div>
              </template>
              <p v-else class="mute note">
                Produção livre não tem gabarito. Compare com a frase de origem e diga com
                sinceridade como saiu.
              </p>
              <p v-if="item.sentence && exercise.kind !== 'ditado'" class="origin" :lang="adapter.locale">
                <span class="lbl">frase de origem</span>
                {{ item.sentence.text }}
              </p>
            </div>
          </template>

          <!-- Ajuda sob pedido, antes de virar: conta no card -->
          <div v-if="!flipped && exercise" class="help">
            <UButton size="xs" variant="ghost" :loading="busy === 'help'" @click="askHelp('translation')">
              Pedir tradução
            </UButton>
            <UButton size="xs" variant="ghost" :loading="busy === 'help'" @click="askHelp('reading')">
              {{ adapter.readingSystem === 'pinyin' ? 'Pedir pinyin' : 'Pedir IPA' }}
            </UButton>
            <span v-if="help" class="help-text" data-testid="rev-help">{{ help }}</span>
            <span v-else class="faint">a ajuda fica contada: com ela, “saiu limpo” vale “travei”</span>
          </div>

          <div v-if="flipped" class="acts">
            <UButton
              v-if="item.sentence"
              size="sm"
              variant="outline"
              @click="listen(item.sentence.text)"
            >
              Ouvir a frase
            </UButton>
            <UButton
              v-if="realLife"
              size="sm"
              variant="outline"
              :to="realLife"
              target="_blank"
              rel="noopener noreferrer"
            >
              Ouvir na vida real
            </UButton>
          </div>

          <div class="prov">
            <span :lang="adapter.locale">{{ item.deck ?? 'sem baralho' }}</span>
            · travou {{ item.card.lapses }}× · pediu ajuda {{ item.card.helpReveals }}×
          </div>
        </article>

        <div class="ruler" aria-label="Quando o card volta">
          <template v-for="(button, position) in [...REVIEW_BUTTONS].reverse()" :key="button.answer">
            <span v-if="position > 0">›</span>
            <s :title="button.label">{{ shortInterval(intervalOf(button.answer)) }}</s>
          </template>
          <span class="right">não lembrei › travei › limpo</span>
        </div>

        <div v-if="flipped" class="rev-acts">
          <UButton
            v-for="button in REVIEW_BUTTONS"
            :key="button.answer"
            :variant="button.answer === 'limpo' ? 'solid' : 'outline'"
            :disabled="busy === 'answer'"
            @click="answer(button.answer)"
          >
            {{ button.label }} <span class="kbd">{{ button.key }}</span>
          </UButton>
        </div>
        <div v-else class="rev-acts left">
          <UButton variant="outline" :disabled="!exercise" @click="flip">
            {{ asks ? 'Conferir' : 'Virar o card' }} <span class="kbd">enter</span>
          </UButton>
          <RecordAttempt
            :key="item.card.id"
            :reference="exercise?.reference ?? item.lexeme.term"
            :adapter="adapter"
          />
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.rev-wrap { max-width: min(46rem, 92%); margin: 0 auto; }
.rev-card {
  background: var(--sup); border: 1px solid var(--nevoa); border-radius: 16px; padding: 34px;
  min-height: 290px; display: flex; flex-direction: column;
}
.top { display: flex; justify-content: space-between; gap: 14px; margin-bottom: 14px; }
.degrau {
  font-family: var(--font-mono); font-size: 0.6562rem; padding: 3px 9px; border-radius: 6px;
  border: 1px solid var(--tinta); color: var(--tinta); white-space: nowrap;
}
.term { font-size: clamp(2.1rem, 3vw, 4rem); font-weight: 500; letter-spacing: -.04em; line-height: 1.1; }
.ipa { font-family: var(--font-mono); font-size: 1rem; color: var(--cinza); margin-top: 10px; }
.sent { font-size: 1.0625rem; line-height: 1.6; margin-top: 16px; color: var(--chumbo); }
.sent b { color: var(--tinta); font-weight: 500; box-shadow: inset 0 -2px 0 var(--tinta); }
.faint { color: var(--cinza); }
.mute { color: var(--fumaca); }
.mono { font-family: var(--font-mono); }
.note { font-size: 0.8125rem; margin-top: 12px; }
.wait { margin-top: 18px; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }

.tf { margin-top: 18px; }
.tf label {
  display: block; font-family: var(--font-mono); font-size: 0.6562rem; letter-spacing: .12em;
  text-transform: uppercase; color: var(--cinza); margin-bottom: 8px;
}
.tf label.ref { margin-top: 14px; }
.tf input {
  width: 100%; height: 3em; padding: 0 1em; border-radius: 12px; border: 1px solid var(--nevoa);
  background: var(--papel); color: var(--tinta); font-size: 0.9375rem; outline: none;
}
.tf input:focus { border-color: var(--tinta); }
.tf-out {
  padding: .75em 1em; border-radius: 12px; border: 1px solid var(--nevoa); background: var(--papel);
  font-size: .95rem; line-height: 1.5; min-height: 2.8em;
}
.tf-out.ok { border-color: var(--tinta); }
.tf-out.no { border-style: dashed; border-color: var(--chumbo); }
.origin { margin-top: 14px; font-size: 0.875rem; color: var(--fumaca); }
.origin .lbl { display: block; margin-bottom: 4px; }

.help { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 16px; font-size: 0.75rem; }
.help-text { color: var(--tinta); }

.prov {
  margin-top: auto; padding-top: 22px; font-family: var(--font-mono); font-size: 0.6562rem;
  color: var(--cinza); border-top: 1px solid var(--nevoa);
}
.ruler {
  display: flex; align-items: center; gap: 8px; margin-top: 18px; font-family: var(--font-mono);
  font-size: 0.6875rem; color: var(--cinza);
}
.ruler s { text-decoration: none; padding: 3px 8px; border: 1px solid var(--nevoa); border-radius: 6px; }
.ruler s:last-of-type { background: var(--tinta); color: var(--papel); border-color: var(--tinta); }
.ruler .right { margin-left: auto; }
.rev-acts { display: flex; flex-wrap: wrap; gap: 9px; margin-top: 16px; }
.rev-acts:not(.left) > * { flex: 1; justify-content: center; }
.kbd {
  font-family: var(--font-mono); font-size: 0.625rem; border: 1px solid var(--nevoa); border-bottom-width: 2px;
  border-radius: 5px; padding: 2px 5px; color: var(--fumaca); background: var(--papel); margin-left: 6px;
}
.rev-done { text-align: center; padding: 56px 20px; }
.rev-done h2 { margin: 12px 0 10px; }
.rev-done .mute + .mute { margin-top: 14px; }
.rev-done .again { margin-top: 24px; }
</style>
