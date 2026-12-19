<script setup lang="ts">
import { getLanguageAdapter, type DifficultyBand, type SourceKind, type SourceSummary } from '@prosa/shared'

/**
 * A estante do leitor (VUL-24): os textos do idioma ativo, para a pessoa
 * escolher o que vai ler. É o que o "Leitor" do menu abre. O último lido
 * fica em destaque no alto; embaixo, um cartão por texto, com o filtro por
 * andamento (lendo, para ler, lidos). Cada cartão tem o selo da dificuldade
 * para a pessoa (VUL-49), e os ainda não começados "no ponto" vêm primeiro.
 */
const props = defineProps<{
  /** O último texto aberto neste navegador, para o "Continuar lendo". */
  lastTextId: number | null
}>()

const preferences = usePreferencesStore()
const reading = useReadingApi()

const adapter = computed(() => getLanguageAdapter(preferences.language))

const sources = ref<SourceSummary[]>([])
const loading = ref(true)
const loadError = ref('')

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    sources.value = await reading.listSources(preferences.language)
  } catch (cause) {
    loadError.value = apiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

const current = computed(() =>
  props.lastTextId === null
    ? null
    : (sources.value.find((source) => source.textId === props.lastTextId) ?? null)
)

const KIND_LABELS: Record<SourceKind, string> = {
  texto: 'texto',
  conversa: 'conversa',
  legenda: 'legenda',
}

const readTo = (source: SourceSummary) => ({ path: '/leitor', query: { texto: source.textId } })

/* ---------- o filtro por andamento ---------- */

type Filter = 'todos' | 'lendo' | 'para-ler' | 'lidos'
const filter = ref<Filter>('todos')

const FILTERS: Record<Filter, { label: string; test: (source: SourceSummary) => boolean }> = {
  todos: { label: 'Todos', test: () => true },
  lendo: { label: 'Lendo', test: (s) => s.progress > 0 && s.progress < 100 },
  'para-ler': { label: 'Para ler', test: (s) => s.progress <= 0 },
  lidos: { label: 'Lidos', test: (s) => s.progress >= 100 },
}

/** Só os filtros que mostram algum texto (mais o "Todos"). */
const filterOptions = computed(() =>
  (Object.keys(FILTERS) as Filter[])
    .map((value) => ({ value, count: sources.value.filter(FILTERS[value].test).length }))
    .filter((option) => option.value === 'todos' || option.count > 0)
    .map((option) => ({ value: option.value, label: `${FILTERS[option.value].label} ${option.count}` }))
)

const activeFilter = computed<Filter>({
  get: () => (filterOptions.value.some((option) => option.value === filter.value) ? filter.value : 'todos'),
  set: (value) => (filter.value = value),
})

/** Os começados primeiro, depois os novos, os lidos por último. */
const stage = (source: SourceSummary) => (source.progress >= 100 ? 2 : source.progress > 0 ? 0 : 1)
/** Entre os novos, os "no ponto" primeiro, depois os fáceis, os difíceis por último. */
const BAND_ORDER: Record<DifficultyBand, number> = { no_ponto: 0, facil: 1, dificil: 2 }
const band = (source: SourceSummary) => (stage(source) === 1 ? BAND_ORDER[source.difficulty.band] : 0)
const visible = computed(() =>
  sources.value
    .filter(FILTERS[activeFilter.value].test)
    .map((source, index) => ({ source, index }))
    .sort((a, b) => stage(a.source) - stage(b.source) || band(a.source) - band(b.source) || a.index - b.index)
    .map((entry) => entry.source)
)

const cardTitle = (source: SourceSummary) =>
  `${source.wordCount} palavras · ${source.difficulty.newPercent}% novas para você`

watch(() => preferences.language, () => {
  filter.value = 'todos'
  load()
}, { immediate: true })
</script>

<template>
  <section>
    <p v-if="loadError" role="alert" class="text-sm text-error">
      {{ loadError }}
    </p>
    <p v-else-if="loading" class="text-fumaca">
      Abrindo a estante…
    </p>

    <div v-else-if="sources.length === 0" class="first">
      <h2>Nada na estante ainda.</h2>
      <p>Cada texto que você cola ou pede aparece aqui, com o quanto você já leu.</p>
      <div class="first-actions">
        <UButton to="/escrever" icon="i-lucide-sparkles">
          Escrever um texto para mim
        </UButton>
        <UButton to="/fontes" icon="i-lucide-plus" variant="outline">
          Colar um texto
        </UButton>
      </div>
    </div>

    <template v-else>
      <!-- o último lido, em destaque -->
      <div v-if="current" class="continue">
        <div class="continue-text">
          <span class="lbl">Continuar lendo</span>
          <h2 :lang="adapter.locale">
            {{ current.title }}
          </h2>
          <p class="continue-meta">
            <template v-if="current.author">
              {{ current.author }} ·
            </template>
            {{ current.wordCount }} palavras
          </p>
          <p class="continue-excerpt" :lang="adapter.locale">
            {{ current.excerpt }}
          </p>
        </div>
        <UButton :to="readTo(current)" size="lg" trailing-icon="i-lucide-arrow-right" class="continue-go">
          Continuar de onde parei
        </UButton>
      </div>

      <div class="library-head">
        <span class="lbl">{{ sources.length }} {{ sources.length === 1 ? 'texto' : 'textos' }}</span>
        <SegmentedSwitch
          v-if="filterOptions.length > 2"
          v-model="activeFilter"
          :options="filterOptions"
          label="Mostrar os textos"
          class="filter"
        />
      </div>

      <ul class="library" aria-label="Seus textos">
        <li v-for="source in visible" :key="source.id">
          <NuxtLink
            :to="readTo(source)"
            class="text-card"
            :class="{ current: source.textId === current?.textId }"
            :title="cardTitle(source)"
          >
            <span class="card-top">
              <span class="lbl">{{ KIND_LABELS[source.kind] }}<template v-if="source.origin === 'ia'"> · escrito pela IA</template></span>
              <span class="difficulty" :class="source.difficulty.band">{{ difficultyLabel(source.difficulty) }}</span>
            </span>
            <span class="text-title" :lang="adapter.locale">{{ source.title }}</span>
            <span v-if="source.author" class="text-author">{{ source.author }}</span>
            <span class="text-excerpt" :lang="adapter.locale">{{ source.excerpt }}</span>
            <span class="text-words">
              {{ source.wordCount }} palavras · {{ difficultyDetail(source.difficulty, adapter) }}
            </span>
          </NuxtLink>
        </li>
        <li class="new-actions">
          <NuxtLink to="/escrever" class="text-card text-new">
            <span class="plus" aria-hidden="true">✦</span>
            <span>Escrever um texto para mim</span>
          </NuxtLink>
          <NuxtLink to="/fontes" class="text-card text-new">
            <span class="plus" aria-hidden="true">+</span>
            <span>Colar um texto</span>
          </NuxtLink>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
/* ---------- o último lido ---------- */
.continue {
  display: flex; align-items: center; gap: 32px; margin-bottom: 36px; padding: 24px 26px;
  background: var(--sup); border: 1px solid var(--nevoa); border-radius: 14px;
}
.continue-text { flex: 1; min-width: 0; }
.continue-text > .lbl { display: block; margin-bottom: 8px; }
.continue-text h2 {
  font-size: clamp(1.4rem, 1.8vw, 1.9rem); font-weight: 500; letter-spacing: -.03em; line-height: 1.15;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.continue-meta { margin-top: 6px; font-family: var(--font-mono); font-size: 0.6875rem; color: var(--cinza); }
.continue-excerpt {
  margin-top: 12px; max-width: 640px; font-size: 0.75rem; line-height: 1.55; color: var(--cinza);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.continue-go { flex: 0 0 auto; }

/* ---------- os textos ---------- */
.library-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
.filter :deep(button) { padding: 0 12px; white-space: nowrap; }

.library {
  list-style: none; margin: 0; padding: 0;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px;
}
.library > li { display: flex; }
/* o "+" da estante: pedir um texto no nível (VUL-50) ou colar */
.library > li.new-actions { flex-direction: column; gap: 14px; }
.new-actions .text-card { min-height: 113px; }
.text-card {
  flex: 1; display: flex; flex-direction: column; gap: 6px; min-height: 240px; padding: 18px 20px;
  color: var(--tinta); text-decoration: none;
  background: var(--sup); border: 1px solid var(--nevoa); border-radius: 12px;
  transition: border-color .15s ease;
}
.text-card:hover, .text-card:focus-visible { border-color: var(--cinza); }
.text-card.current { border-color: var(--tinta); }
.card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
/* o selo da dificuldade (VUL-49): pastel com a tinta escura nos dois temas */
.difficulty {
  padding: 2px 8px; border-radius: 999px; font-size: 0.6875rem; line-height: 1.4; color: var(--mk-ink);
}
.difficulty.facil { background: var(--mk-sabida); }
.difficulty.no_ponto { background: var(--mk-verde); }
.difficulty.dificil { background: var(--mk-trava); }
.text-title {
  margin-top: 2px; font-size: 0.9375rem; font-weight: 500; line-height: 1.35; letter-spacing: -.02em;
  overflow-wrap: anywhere;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.text-author { font-size: 0.75rem; color: var(--fumaca); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* o começo do texto, bem pequeno e cinza */
.text-excerpt {
  margin: 4px 0 14px; font-size: 0.75rem; line-height: 1.6; color: var(--cinza);
  display: -webkit-box; -webkit-line-clamp: 7; -webkit-box-orient: vertical; overflow: hidden;
}
.text-words { margin-top: auto; font-family: var(--font-mono); font-size: 0.625rem; color: var(--cinza); }

/* o cartão vazio no fim: colar mais um texto */
.text-new {
  align-items: center; justify-content: center; gap: 4px;
  background: transparent; border: 1px dashed var(--nevoa); color: var(--cinza); font-size: 0.8125rem;
}
.text-new:hover, .text-new:focus-visible { color: var(--tinta); }
.text-new .plus { font-size: 1.375rem; font-weight: 300; line-height: 1; }

/* ---------- estante vazia ---------- */
.first {
  max-width: 440px; margin: 48px auto; text-align: center;
  padding: 32px 28px; border: 1px dashed var(--nevoa); border-radius: 14px;
}
.first h2 { font-size: 1.25rem; font-weight: 500; letter-spacing: -.03em; }
.first-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
.first p { margin: 8px 0 20px; font-size: 0.8125rem; line-height: 1.6; color: var(--fumaca); }

@media (max-width: 720px) {
  .continue { flex-direction: column; align-items: stretch; gap: 20px; padding: 20px; }
  .continue-text h2 { white-space: normal; }
  .library-head { flex-direction: column; align-items: flex-start; }
}
</style>
