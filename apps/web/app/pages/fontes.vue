<script setup lang="ts">
import { getLanguageAdapter, type SourceKind, type TextDifficulty } from '@prosa/shared'

useHead({ title: 'Colar um texto — Prosa' })

const preferences = usePreferencesStore()
const reading = useReadingApi()

const adapter = computed(() => getLanguageAdapter(preferences.language))

const KINDS: { value: SourceKind; label: string }[] = [
  { value: 'texto', label: 'Texto' },
  { value: 'conversa', label: 'Conversa' },
  { value: 'legenda', label: 'Legenda' },
]

const title = ref('')
const kind = ref<SourceKind>('texto')
const url = ref('')
const author = ref('')
const body = ref('')
const saving = ref(false)
const saveError = ref('')

/* ---------- a dificuldade antes de salvar (VUL-49) ---------- */

const scaffolds = useScaffolds()
const difficulty = ref<TextDifficulty | null>(null)
/** Espera a pessoa parar de colar ou digitar antes de perguntar ao servidor. */
const DIFFICULTY_WAIT_MS = 600
let difficultyTimer: ReturnType<typeof setTimeout> | undefined
let difficultyRequest = 0

watch([body, () => preferences.language], ([text, language]) => {
  clearTimeout(difficultyTimer)
  const request = ++difficultyRequest
  if (!/[\p{L}\p{N}]/u.test(text)) {
    difficulty.value = null
    return
  }
  difficultyTimer = setTimeout(async () => {
    try {
      const result = await reading.sourceDifficulty(language, text)
      if (request === difficultyRequest) difficulty.value = result
    } catch {
      // é só um aviso: sem ele, salvar continua igual
      if (request === difficultyRequest) difficulty.value = null
    }
  }, DIFFICULTY_WAIT_MS)
})
onBeforeUnmount(() => clearTimeout(difficultyTimer))

const difficultyText = computed(() =>
  difficulty.value && difficulty.value.wordCount > 0
    ? difficultyMessage(difficulty.value, adapter.value, scaffolds.level.value)
    : ''
)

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
  <section class="wrap">
    <NuxtLink to="/leitor" class="lbl back">← Estante</NuxtLink>
    <NuxtLink to="/escrever" class="lbl back ask">Sem texto? Peça um no seu nível →</NuxtLink>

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
          :rows="10"
          autoresize
          :maxrows="22"
          class="w-full"
          placeholder="Cole aqui o texto original"
        />
      </UFormField>

      <p v-if="difficultyText" class="difficulty" :class="difficulty?.band" aria-live="polite">
        {{ difficultyText }}
        <template v-if="difficulty?.band === 'dificil'">
          Você pode salvar do mesmo jeito.
        </template>
      </p>

      <p v-if="saveError" role="alert" class="text-sm text-error">
        {{ saveError }}
      </p>

      <div>
        <UButton type="submit" :loading="saving">
          Salvar e abrir no leitor
        </UButton>
      </div>
    </form>
  </section>
</template>

<style scoped>
.wrap { max-width: min(52rem, 100%); margin: 0 auto; }
.back { display: inline-block; margin-bottom: 12px; text-decoration: none; }
.back:hover { color: var(--tinta); }
.ask { float: right; }
.paste { display: flex; flex-direction: column; gap: 14px; }
.row { display: flex; gap: 12px; flex-wrap: wrap; }
.row .grow { flex: 1 1 200px; }
/* o aviso da dificuldade: só informa, o texto salva do mesmo jeito */
.difficulty {
  padding: 10px 14px; border-radius: 10px; font-size: 0.8125rem; line-height: 1.5; color: var(--mk-ink);
}
.difficulty.facil { background: var(--mk-sabida); }
.difficulty.no_ponto { background: var(--mk-verde); }
.difficulty.dificil { background: var(--mk-trava); }
</style>
