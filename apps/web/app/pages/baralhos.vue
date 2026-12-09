<script setup lang="ts">
import {
  getLanguageAdapter,
  type DeckCardView,
  type DeckView,
  type SenseChoice,
} from '@prosa/shared'

useHead({ title: 'Baralhos — Prosa' })

/**
 * Um baralho por texto. Cada card é uma palavra NUM SENTIDO: mostra o
 * sentido e as frases onde apareceu. Dá para trocar o sentido, desmarcar
 * (tira as marcas deste texto) e arquivar (sai da fila, mantém o histórico).
 * O sentido marcado como "já sei" ganha o selo e o "Voltar a estudar": é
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
/** O card com a lista de sentidos aberta: a chave é deck:card. */
const choosing = ref<{ key: string; occurrenceId: number; choices: SenseChoice[] } | null>(null)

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

watch(() => preferences.language, load, { immediate: true })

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

async function openSenses(deck: DeckView, item: DeckCardView) {
  const key = keyOf(deck, item)
  if (choosing.value?.key === key) {
    choosing.value = null
    return
  }
  const occurrence = inDeck(deck, item)[0]
  if (!occurrence) return
  busy.value = `${key}:senses`
  try {
    const choices = await reading.senses(occurrence.id)
    choosing.value = { key, occurrenceId: occurrence.id, choices }
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    busy.value = null
  }
}

function choose(senseId: number) {
  const current = choosing.value
  if (!current) return
  choosing.value = null
  return act(
    `${current.key}:choose`,
    () => reading.chooseSense(current.occurrenceId, senseId),
    'Sentido trocado.'
  )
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

const senseText = (item: DeckCardView) => item.sense?.gloss ?? item.translation
</script>

<template>
  <section>
    <PageHead label="Baralhos" title="Um por fonte lida">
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

    <div v-else class="decks">
      <article v-for="deck in decks" :key="deck.id" class="deck">
        <header class="deck-head">
          <h2 :lang="adapter.locale">
            {{ deck.name }}
          </h2>
          <span class="lbl">{{ deck.cards.length }} {{ deck.cards.length === 1 ? 'card' : 'cards' }}</span>
          <NuxtLink :to="{ path: '/leitor', query: { texto: deck.textId } }" class="open">
            abrir no leitor
          </NuxtLink>
        </header>

        <p v-if="deck.cards.length === 0" class="none">
          Nada marcado neste texto.
        </p>

        <ul class="cards">
          <li
            v-for="item in deck.cards"
            :key="item.card.id"
            class="card-row"
            :class="{ arch: item.card.archived }"
          >
            <div class="top">
              <span class="term" :lang="adapter.locale">{{ item.lexeme.term }}</span>
              <span v-if="item.card.reviewCards > 0" class="chip" title="Os cards das frases deste sentido na revisão">
                {{ item.card.reviewCards }} {{ item.card.reviewCards === 1 ? 'card' : 'cards' }} na revisão
              </span>
              <span v-if="item.card.archived" class="chip">arquivado</span>
              <span v-if="item.card.known" class="chip" title="Fora da fila; o histórico fica">já sei</span>
            </div>

            <p class="sense" :class="{ none: !item.sense }">
              <span v-if="item.sense?.partOfSpeech" class="pos">{{ item.sense.partOfSpeech }}</span>
              {{ item.sense ? senseText(item) : 'sentido a definir' }}
            </p>

            <ul class="sentences">
              <li v-for="occurrence in item.occurrences" :key="occurrence.id" :lang="adapter.locale">
                {{ occurrence.sentence }}
                <span v-if="occurrence.textId !== deck.textId" class="other">· outro texto</span>
              </li>
            </ul>

            <ul v-if="choosing?.key === keyOf(deck, item)" class="choices">
              <li v-if="choosing.choices.length === 0" class="none">
                o dicionário não tem sentidos desta palavra
              </li>
              <li v-for="choice in choosing.choices" :key="choice.id">
                <button
                  type="button"
                  class="choice"
                  :class="{ current: choice.current }"
                  :disabled="choice.current"
                  @click="choose(choice.id)"
                >
                  <span v-if="choice.partOfSpeech" class="pos">{{ choice.partOfSpeech }}</span>
                  <span v-if="choice.reading" class="pos">{{ choice.reading }}</span>
                  {{ choice.gloss ?? choice.translation }}
                </button>
              </li>
            </ul>

            <div class="acts">
              <UButton
                size="xs"
                variant="outline"
                :loading="busy === `${keyOf(deck, item)}:senses`"
                @click="openSenses(deck, item)"
              >
                {{ choosing?.key === keyOf(deck, item) ? 'Fechar' : 'Trocar sentido' }}
              </UButton>
              <UButton
                size="xs"
                variant="ghost"
                :loading="busy === `${keyOf(deck, item)}:unmark`"
                @click="unmark(deck, item)"
              >
                Desmarcar
              </UButton>
              <UButton
                v-if="item.card.known"
                size="xs"
                variant="ghost"
                :loading="busy === `${keyOf(deck, item)}:forget`"
                @click="forget(deck, item)"
              >
                Voltar a estudar
              </UButton>
              <UButton
                v-if="!item.card.archived"
                size="xs"
                variant="ghost"
                :loading="busy === `${keyOf(deck, item)}:archive`"
                @click="archive(deck, item)"
              >
                Arquivar
              </UButton>
            </div>
          </li>
        </ul>
      </article>
    </div>
  </section>
</template>

<style scoped>
/* Baralhos do protótipo (.deck, .deck.arch), com os cards abertos */
.decks { display: flex; flex-direction: column; gap: 18px; }
.deck { background: var(--sup); border: 1px solid var(--nevoa); border-radius: 14px; padding: 20px; }
.deck-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.deck-head h2 { font-size: 1.05rem; font-weight: 500; letter-spacing: -.02em; }
.deck-head h2:lang(zh) { font-size: 1.25rem; }
.open { margin-left: auto; font-size: 0.75rem; color: var(--tinta); text-decoration: underline; text-underline-offset: 3px; }

.cards { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.card-row { border: 1px solid var(--nevoa); border-radius: 12px; padding: 13px 14px; background: var(--papel); display: flex; flex-direction: column; gap: 7px; }
.card-row.arch { border-style: dashed; }
.card-row.arch .term, .card-row.arch .sense { color: var(--cinza); }
.top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.term { font-weight: 500; font-size: 1rem; letter-spacing: -.02em; }
.term:lang(zh) { font-size: 1.5rem; line-height: 1.2; }
.sense { font-size: 0.8125rem; line-height: 1.5; color: var(--tinta); }
.sense.none, .none { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--cinza); }
.pos { font-family: var(--font-mono); font-size: 0.625rem; color: var(--cinza); margin-right: 4px; }
.sentences { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
.sentences li { font-size: 0.75rem; color: var(--fumaca); line-height: 1.45; padding-left: 10px; border-left: 2px solid var(--nevoa); }
.sentences li:lang(zh) { font-size: 0.95rem; }
.other { font-family: var(--font-mono); font-size: 0.625rem; color: var(--cinza); }
.choices { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 240px; overflow-y: auto; }
.choice {
  width: 100%; text-align: left; border: 1px solid var(--nevoa); border-radius: 8px; padding: 7px 9px;
  background: var(--sup); color: var(--tinta); font: inherit; font-size: 0.7812rem; line-height: 1.45; cursor: pointer;
}
.choice:hover:not(:disabled) { border-color: var(--chumbo); }
.choice.current { border-color: var(--tinta); cursor: default; }
.acts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 2px; }

@media (max-width: 900px) {
  .cards { grid-template-columns: 1fr; }
}
</style>
