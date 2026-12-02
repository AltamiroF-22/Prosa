<script setup lang="ts">
import { getLanguageAdapter, type SourceKind, type SourceSummary } from '@prosa/shared'

useHead({ title: 'Fontes — Prosa' })

const preferences = usePreferencesStore()
const reading = useReadingApi()

const adapter = computed(() => getLanguageAdapter(preferences.language))

const KINDS: { value: SourceKind; label: string }[] = [
  { value: 'texto', label: 'Texto' },
  { value: 'conversa', label: 'Conversa' },
  { value: 'legenda', label: 'Legenda' },
]
const kindLabel = (kind: SourceKind) => KINDS.find((item) => item.value === kind)?.label ?? kind

/* ---------- estante ---------- */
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

watch(() => preferences.language, load, { immediate: true })

/* ---------- colar um texto ---------- */
const title = ref('')
const kind = ref<SourceKind>('texto')
const url = ref('')
const author = ref('')
const body = ref('')
const saving = ref(false)
const saveError = ref('')

async function save() {
  saveError.value = ''
  saving.value = true
  try {
    const source = await reading.createSource({
      language: preferences.language,
      title: title.value,
      kind: kind.value,
      url: url.value.trim() || null,
      author: author.value.trim() || null,
      // o texto vai exatamente como foi colado
      body: body.value,
    })
    title.value = ''
    kind.value = 'texto'
    url.value = ''
    author.value = ''
    body.value = ''
    await navigateTo({ path: '/leitor', query: { texto: source.textId } })
  } catch (cause) {
    saveError.value = apiErrorMessage(cause)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section>
    <PageHead label="Fontes" title="Conteúdo real, nunca gerado">
      O texto que você lê foi escrito ou falado por gente de verdade. Cole aqui do jeito que está:
      nada é reescrito “para ficar mais fácil”.
    </PageHead>

    <div class="top">
      <form class="card paste" aria-label="Colar um texto" @submit.prevent="save">
        <div class="lbl">
          Colar um texto · {{ adapter.label }}
        </div>

        <div class="row">
          <UFormField label="Título" name="title" class="grow">
            <UInput v-model="title" required maxlength="200" class="w-full" />
          </UFormField>
          <UFormField label="Tipo" name="kind">
            <USelect v-model="kind" :items="KINDS" class="w-40" />
          </UFormField>
        </div>

        <div class="row">
          <UFormField label="Link de origem" name="url" hint="Opcional" class="grow">
            <UInput v-model="url" type="url" placeholder="https://…" class="w-full" />
          </UFormField>
          <UFormField label="Autor" name="author" hint="Opcional" class="grow">
            <UInput v-model="author" maxlength="200" class="w-full" />
          </UFormField>
        </div>

        <UFormField label="Texto" name="body">
          <UTextarea
            v-model="body"
            :lang="adapter.locale"
            required
            :rows="8"
            autoresize
            :maxrows="18"
            class="w-full"
            placeholder="Cole aqui o texto original"
          />
        </UFormField>

        <p v-if="saveError" role="alert" class="text-sm text-error">
          {{ saveError }}
        </p>

        <div>
          <UButton type="submit" :loading="saving">
            Salvar e abrir no leitor
          </UButton>
        </div>
      </form>

      <aside class="card how">
        <div class="lbl">
          Como funciona
        </div>
        <ol>
          <li><b>Colar.</b> Texto, conversa ou legenda, com o link de onde veio.</li>
          <li><b>Ler.</b> No leitor, clique numa palavra ou arraste sobre um trecho para marcar.</li>
          <li><b>Treinar.</b> Cada marca vira um card com a frase de origem e entra na fila do dia.</li>
        </ol>
        <p>
          <b>Cobertura</b> é quanto do texto você já tem como card no degrau 3 ou mais. Acima de 90%,
          a leitura flui.
        </p>
      </aside>
    </div>

    <div class="lbl shelf-label">
      Na sua estante · {{ adapter.label }}
    </div>

    <p v-if="loadError" role="alert" class="text-sm text-error">
      {{ loadError }}
    </p>
    <div v-else-if="!loading && sources.length === 0" class="empty">
      Nada na estante ainda.<br>Cole um texto acima para começar.
    </div>
    <div v-else class="shelf">
      <article v-for="source in sources" :key="source.id" class="card src">
        <div class="src-top">
          <h3 :lang="adapter.locale">
            {{ source.title }}
          </h3>
          <span class="chip">{{ kindLabel(source.kind) }}</span>
        </div>
        <p>
          {{ source.wordCount }} palavras
          <template v-if="source.author">
            · {{ source.author }}
          </template>
          <template v-if="source.progress > 0">
            · {{ source.progress }}% lido
          </template>
        </p>
        <div
          class="bar"
          role="meter"
          :aria-valuenow="source.coverage"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-label="Cobertura"
        >
          <i :style="{ width: `${source.coverage}%` }" />
        </div>
        <div class="src-foot">
          <UButton size="sm" :to="{ path: '/leitor', query: { texto: source.textId } }">
            Abrir no leitor
          </UButton>
          <span class="lbl" title="A palavra sem marca conta pelo melhor card dela: o domínio é do sentido">{{ source.coverage }}% · cobertura aproximada</span>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.top { display: grid; grid-template-columns: 1.4fr 1fr; gap: 14px; margin-bottom: 30px; }
.paste { display: flex; flex-direction: column; gap: 14px; }
.row { display: flex; gap: 12px; flex-wrap: wrap; }
.row .grow { flex: 1 1 200px; }
.how ol { margin: 12px 0 0; padding-left: 1.1em; display: flex; flex-direction: column; gap: 8px; }
.how li, .how p { font-size: 0.8125rem; color: var(--fumaca); }
.how b { color: var(--tinta); font-weight: 500; }
.how p { margin-top: 14px; }

.shelf-label { margin-bottom: 12px; }
.shelf { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.src { display: flex; flex-direction: column; }
.src-top { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 9px; }
.src-top h3:lang(zh) { font-size: 1.15rem; }
.src p { font-size: 0.8125rem; color: var(--fumaca); margin-bottom: 14px; }
.src-foot { margin-top: auto; padding-top: 16px; display: flex; align-items: center; gap: 10px; }

@media (max-width: 900px) {
  .top, .shelf { grid-template-columns: 1fr; }
}
</style>
