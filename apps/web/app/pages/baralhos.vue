<script setup lang="ts">
import {
  getLanguageAdapter,
  type DeckCardView,
  type DeckView,
  type WordState,
} from '@prosa/shared'

useHead({ title: 'Baralhos — Prosa' })

/**
 * Um baralho por texto. À esquerda, a lista dos baralhos; à direita, as
 * fichas do baralho aberto. Cada ficha é uma palavra NUM SENTIDO: mostra o
 * sentido e as frases onde apareceu. Pelo "⋯" dá para desmarcar (tira as
 * marcas deste texto) e arquivar (sai da fila, mantém o histórico). O
 * sentido marcado como "já sei" ganha o selo e o "Voltar a estudar": é
 * aqui que a pessoa vê e desfaz o que disse que sabia.
 */
const preferences = usePreferencesStore()
const reading = useReadingApi()
const toast = useToast()

const adapter = computed(() => getLanguageAdapter(preferences.language))
const decks = ref<DeckView[]>([])
const loading = ref(true)
const error = ref('')
const busy = ref<string | null>(null)
async function load() {
  error.value = ''
  try {
    decks.value = await reading.decks(preferences.language)
  } catch (cause) {
    error.value = apiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

/* ---------- o baralho aberto ---------- */

const selectedId = ref<number | null>(null)
const deck = computed(
  () => decks.value.find((item) => item.id === selectedId.value) ?? decks.value[0] ?? null
)

function open(item: DeckView) {
  selectedId.value = item.id
  filter.value = 'todas'
}

/* ---------- o estado de cada ficha, nas cores do leitor ---------- */

const STATE_LABELS: Record<WordState, string> = {
  user: 'marcada',
  alvo: 'alvo do treino',
  trava: 'travou',
  sabida: 'já sei',
}
const STATE_HINTS: Record<WordState, string> = {
  user: 'Marcada por você: tem card e está na fila',
  alvo: 'A tradução de uma frase está firme',
  trava: 'Os cards das frases já travaram duas vezes ou mais',
  sabida: 'Você disse que já sabe este sentido: fora da fila, o histórico fica',
}
const stateColor = (state: WordState) => `var(--mk-${state})`

/** Quantos cards das frases do baralho estão na revisão. */
const inReview = (item: DeckView) =>
  item.cards.reduce((sum, card) => sum + (card.card.archived ? 0 : card.card.reviewCards), 0)

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/* ---------- filtro das fichas ---------- */

type Filter = 'todas' | 'estudando' | 'sabidas' | 'arquivadas'
const filter = ref<Filter>('todas')

const FILTERS: Record<Filter, { label: string; test: (item: DeckCardView) => boolean }> = {
  todas: { label: 'Todas', test: () => true },
  estudando: { label: 'Estudando', test: (item) => !item.card.archived && !item.card.known },
  sabidas: { label: 'Já sei', test: (item) => item.card.known },
  arquivadas: { label: 'Arquivadas', test: (item) => item.card.archived },
}

/** Só os filtros que mostram alguma ficha (mais o "Todas"). */
const filterOptions = computed(() => {
  const cards = deck.value?.cards ?? []
  return (Object.keys(FILTERS) as Filter[])
    .map((value) => ({ value, count: cards.filter(FILTERS[value].test).length }))
    .filter((option) => option.value === 'todas' || option.count > 0)
    .map((option) => ({ value: option.value, label: `${FILTERS[option.value].label} ${option.count}` }))
})

/** O filtro que ficou vazio (arquivou a última, por exemplo) volta para "Todas". */
const activeFilter = computed<Filter>({
  get: () =>
    filterOptions.value.some((option) => option.value === filter.value) ? filter.value : 'todas',
  set: (value) => (filter.value = value),
})

const visibleCards = computed(() =>
  (deck.value?.cards ?? []).filter(FILTERS[activeFilter.value].test)
)

watch(() => preferences.language, () => {
  selectedId.value = null
  filter.value = 'todas'
  load()
}, { immediate: true })

/* ---------- ações ---------- */

const keyOf = (deck: DeckView, item: DeckCardView) => `${deck.id}:${item.card.id}`

/** As marcas deste card neste texto. */
const inDeck = (deck: DeckView, item: DeckCardView) =>
  item.occurrences.filter((occurrence) => occurrence.textId === deck.textId)

async function act(key: string, action: () => Promise<unknown>, done?: string) {
  busy.value = key
  try {
    await action()
    if (done) toast.add({ title: done })
    await load()
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    busy.value = null
  }
}

function unmark(deck: DeckView, item: DeckCardView) {
  return act(
    `${keyOf(deck, item)}:unmark`,
    async () => {
      for (const occurrence of inDeck(deck, item)) await reading.unmark(occurrence.id)
    },
    'Desmarcado deste texto.'
  )
}

function archive(deck: DeckView, item: DeckCardView) {
  return act(
    `${keyOf(deck, item)}:archive`,
    () => reading.archiveCard(item.card.id),
    'Arquivado: saiu da fila e o histórico fica.'
  )
}

/** O sentido sabido ("já sei") volta para a fila, com o histórico. */
function forget(deck: DeckView, item: DeckCardView) {
  return act(
    `${keyOf(deck, item)}:forget`,
    () => reading.forgetCard(item.card.id),
    'De volta à fila: este sentido volta a ser estudado.'
  )
}

/** O menu "⋯" da ficha: o que não é trocar o sentido. */
function moreActions(deck: DeckView, item: DeckCardView) {
  return [
    ...(item.card.known
      ? [{ label: 'Voltar a estudar', icon: 'i-lucide-rotate-ccw', onSelect: () => forget(deck, item) }]
      : []),
    { label: 'Desmarcar deste texto', icon: 'i-lucide-eraser', onSelect: () => unmark(deck, item) },
    ...(item.card.archived
      ? []
      : [{ label: 'Arquivar', icon: 'i-lucide-archive', onSelect: () => archive(deck, item) }]),
  ]
}

const senseText = (item: DeckCardView) => item.sense?.gloss ?? item.translation

/**
 * A palavra dentro da frase, para pintar como no leitor. Prefere o lugar em
 * que ela está inteira (sem letra colada dos lados: "like", não "likely");
 * sem isso, o primeiro lugar em que aparece. Não achou: a frase sem destaque.
 */
function highlight(sentence: string, term: string) {
  const haystack = sentence.toLocaleLowerCase()
  const needle = term.toLocaleLowerCase()
  if (!needle) return null
  const letter = /[\p{L}\p{N}]/u
  let first = -1
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    if (first === -1) first = at
    const before = sentence[at - 1] ?? ''
    const after = sentence[at + needle.length] ?? ''
    if (!letter.test(before) && !letter.test(after)) {
      first = at
      break
    }
  }
  if (first === -1) return null
  return {
    before: sentence.slice(0, first),
    match: sentence.slice(first, first + needle.length),
    after: sentence.slice(first + needle.length),
  }
}
</script>

<template>
  <section>
    <PageHead label="Baralhos" :title="`Um por texto lido · ${adapter.label}`">
      O baralho organiza e dá contexto. Ele não é a unidade de estudo: a unidade é a palavra num
      sentido, e a fila do dia é uma só.
    </PageHead>

    <p v-if="error" role="alert" class="text-sm text-error">
      {{ error }}
    </p>
    <p v-else-if="loading" class="text-fumaca">
      Abrindo os baralhos…
    </p>
    <div v-else-if="decks.length === 0" class="empty">
      Nenhum baralho em {{ adapter.label }} ainda.<br>
      <NuxtLink to="/fontes" class="text-tinta underline underline-offset-4">
        Cole um texto em Fontes e marque o que quer estudar
      </NuxtLink>
    </div>

    <div v-else class="layout">
      <!-- a lista dos baralhos, um por texto -->
      <nav class="deck-list" aria-label="Seus baralhos">
        <span class="lbl">{{ plural(decks.length, 'baralho', 'baralhos') }}</span>
        <ul>
          <li v-for="item in decks" :key="item.id">
            <button
              type="button"
              class="deck-item"
              :class="{ on: deck?.id === item.id }"
              :aria-pressed="deck?.id === item.id"
              @click="open(item)"
            >
              <span class="deck-name" :lang="adapter.locale">{{ item.name }}</span>
              <span class="deck-count">{{ item.cards.length }}</span>
            </button>
          </li>
        </ul>
      </nav>

      <!-- o baralho aberto -->
      <article v-if="deck" class="deck">
        <header class="deck-head">
          <div class="deck-title">
            <h2 :lang="adapter.locale">
              {{ deck.name }}
            </h2>
            <p class="deck-meta">
              {{ plural(deck.cards.length, 'ficha', 'fichas') }}
              <template v-if="inReview(deck) > 0">
                · {{ inReview(deck) }} na revisão
              </template>
            </p>
          </div>
          <UButton
            :to="{ path: '/leitor', query: { texto: deck.textId } }"
            variant="ghost"
            color="neutral"
            size="sm"
            trailing-icon="i-lucide-arrow-up-right"
          >
            Abrir no leitor
          </UButton>
        </header>

        <SegmentedSwitch
          v-if="filterOptions.length > 1"
          v-model="activeFilter"
          class="filter"
          :options="filterOptions"
          label="Mostrar as fichas"
        />

        <p v-if="deck.cards.length === 0" class="empty">
          Nada marcado neste texto.<br>
          <NuxtLink :to="{ path: '/leitor', query: { texto: deck.textId } }" class="text-tinta underline underline-offset-4">
            Abra no leitor e marque o que quer estudar
          </NuxtLink>
        </p>

        <ul class="fichas">
          <li
            v-for="item in visibleCards"
            :key="item.card.id"
            class="card-row ficha"
            :class="{ arch: item.card.archived }"
            :style="{ '--st': stateColor(item.card.state) }"
          >
            <div class="ficha-top">
              <span class="lbl" :title="STATE_HINTS[item.card.state]">
                {{ item.card.archived ? 'arquivado' : STATE_LABELS[item.card.state] }}
                <template v-if="!item.card.archived && item.card.reviewCards > 0">
                  · {{ item.card.reviewCards }} na revisão
                </template>
              </span>
              <UDropdownMenu :items="moreActions(deck, item)" :content="{ align: 'end' }">
                <UButton
                  class="more"
                  size="xs"
                  variant="ghost"
                  color="neutral"
                  icon="i-lucide-ellipsis"
                  :loading="busy?.startsWith(`${keyOf(deck, item)}:`)"
                  :aria-label="`Mais ações de ${item.lexeme.term}`"
                />
              </UDropdownMenu>
            </div>

            <p class="term" :lang="adapter.locale">
              <span>{{ item.lexeme.term }}</span>
            </p>

            <p class="sense" :class="{ none: !item.sense }">
              <span v-if="item.sense?.partOfSpeech" class="pos">{{ item.sense.partOfSpeech }}</span>
              {{ item.sense ? senseText(item) : 'sentido a definir' }}
            </p>

            <ul v-if="item.occurrences.length > 0" class="sentences">
              <li
                v-for="occurrence in item.occurrences"
                :key="occurrence.id"
                :class="{ elsewhere: occurrence.textId !== deck.textId }"
                :lang="adapter.locale"
              >
                <template v-for="(parts, i) in [highlight(occurrence.sentence, item.lexeme.term)]" :key="i">
                  <template v-if="parts">
                    {{ parts.before }}<b>{{ parts.match }}</b>{{ parts.after }}
                  </template>
                  <template v-else>
                    {{ occurrence.sentence }}
                  </template>
                </template>
                <span v-if="occurrence.textId !== deck.textId" class="other">· outro texto</span>
              </li>
            </ul>
          </li>
        </ul>
      </article>
    </div>
  </section>
</template>

<style scoped>
/* duas colunas: a lista dos baralhos e o baralho aberto */
.layout { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 32px; align-items: start; }

/* ---------- a lista dos baralhos ---------- */
.deck-list { position: sticky; top: 16px; }
.deck-list .lbl { display: block; padding: 0 10px 10px; }
.deck-list ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.deck-item {
  width: 100%; display: flex; align-items: baseline; gap: 10px; padding: 8px 10px;
  border: 0; border-radius: 8px; background: none; color: var(--fumaca); text-align: left;
  font: inherit; font-size: 0.8438rem; cursor: pointer; transition: background .15s, color .15s;
}
.deck-item:hover { background: var(--areia); color: var(--tinta); }
.deck-item.on { background: var(--areia); color: var(--tinta); font-weight: 500; }
.deck-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.deck-count { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--cinza); }

/* ---------- o baralho aberto ---------- */
.deck-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.deck-title { min-width: 0; }
.deck-title h2 { font-size: clamp(1.25rem, 1.5vw, 1.6rem); font-weight: 500; letter-spacing: -.03em; }
.deck-meta { margin-top: 4px; font-family: var(--font-mono); font-size: 0.6875rem; color: var(--cinza); }
.filter { width: fit-content; margin: 18px 0 16px; }
.filter :deep(button) { padding: 0 12px; white-space: nowrap; }

/* ---------- as fichas ---------- */
.fichas {
  list-style: none; margin: 0; padding: 0;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px;
}
.ficha {
  display: flex; flex-direction: column; gap: 8px; padding: 14px 16px 16px;
  background: var(--sup); border: 1px solid var(--nevoa); border-radius: 12px;
}
.ficha.arch { background: transparent; border-style: dashed; }
.ficha.arch .term, .ficha.arch .sense, .ficha.arch .sentences { opacity: .5; }

.ficha-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: -2px -6px 0 0; }

/* a palavra com o marca-texto do estado, como a marca no leitor */
.term { font-size: 1.25rem; font-weight: 500; letter-spacing: -.03em; line-height: 1.25; overflow-wrap: anywhere; }
.term > span {
  background: var(--st); color: var(--mk-ink); border-radius: 3px;
  box-shadow: -.18em 0 0 var(--st), .18em 0 0 var(--st);
  box-decoration-break: clone; -webkit-box-decoration-break: clone;
}
.term:lang(zh) { font-size: 1.6rem; letter-spacing: 0; }

.sense { font-size: 0.8125rem; line-height: 1.5; color: var(--chumbo); }
.sense.none { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--cinza); }
.pos { font-family: var(--font-mono); font-size: 0.625rem; color: var(--cinza); margin-right: 4px; }

.sentences { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.sentences li { font-size: 0.75rem; line-height: 1.5; color: var(--fumaca); }
.sentences li:lang(zh) { font-size: 0.9375rem; }
.sentences b { font-weight: 600; color: var(--tinta); }
.sentences li.elsewhere { color: var(--cinza); }
.other { font-family: var(--font-mono); font-size: 0.625rem; color: var(--cinza); }

@media (max-width: 860px) {
  .layout { grid-template-columns: 1fr; gap: 20px; }
  .deck-list { position: static; }
  .deck-list ul { flex-direction: row; overflow-x: auto; padding-bottom: 4px; }
  .deck-item { white-space: nowrap; width: auto; }
}
</style>
