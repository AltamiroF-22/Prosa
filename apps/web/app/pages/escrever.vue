<script setup lang="ts">
import { FetchError } from 'ofetch'
import {
  LANGUAGE_LEVEL_LABELS,
  TEXT_LENGTHS,
  TEXT_LENGTH_LABELS,
  TEXT_LENGTH_WORDS,
  TEXT_TOPICS,
  TEXT_TOPIC_LABELS,
  TRANSLATION_ERROR_CODES,
  UNSET_LEVEL,
  getLanguageAdapter,
  type TextLength,
  type TextTopic,
  type TranslationUnavailable,
} from '@prosa/shared'

/**
 * "Escrever um texto para mim" (VUL-50): quem ainda não tem o que colar
 * escolhe o tema e o tamanho, e a IA escreve um texto no nível dele. O
 * servidor confere o nível com o dicionário; o texto vira uma fonte comum e
 * abre no leitor.
 */
useHead({ title: 'Um texto no seu nível — Prosa' })

const preferences = usePreferencesStore()
const reading = useReadingApi()
const scaffolds = useScaffolds()

const adapter = computed(() => getLanguageAdapter(preferences.language))
/** O nível que vale (sem resposta, o padrão) e o do dicionário que a IA usa. */
const level = computed(() => scaffolds.level.value ?? UNSET_LEVEL)
const levelText = computed(
  () =>
    `${LANGUAGE_LEVEL_LABELS[level.value]} · ${adapter.value.levelLabel(adapter.value.assumedKnownLevel[level.value])}`
)

const topic = ref<TextTopic>('surpresa')
const length = ref<TextLength>('curto')
const lengthOptions = TEXT_LENGTHS.map((value) => ({
  value,
  label: `${TEXT_LENGTH_LABELS[value]} (~${TEXT_LENGTH_WORDS[value]} palavras)`,
}))

const writing = ref(false)
const writeError = ref('')

async function write() {
  writeError.value = ''
  writing.value = true
  try {
    const source = await reading.writeText({
      language: preferences.language,
      topic: topic.value,
      length: length.value,
    })
    await navigateTo({ path: '/leitor', query: { texto: source.textId } })
  } catch (cause) {
    // sem IA ou no limite, o servidor diz por quê
    const data = cause instanceof FetchError ? (cause.data as TranslationUnavailable | undefined) : undefined
    writeError.value =
      data && (TRANSLATION_ERROR_CODES as readonly string[]).includes(data.code)
        ? data.message
        : apiErrorMessage(cause)
  } finally {
    writing.value = false
  }
}
</script>

<template>
  <section class="wrap">
    <NuxtLink to="/leitor" class="lbl back">← Estante</NuxtLink>

    <form class="card write" aria-label="Escrever um texto para mim" @submit.prevent="write">
      <div class="lbl">
        Um texto no seu nível · {{ adapter.label }}
      </div>
      <p class="intro">
        A IA escreve um texto curto com as palavras que você já pode ler ({{ levelText }}) e as que
        você estuda. Ele entra na estante como qualquer texto.
      </p>

      <fieldset class="topics">
        <legend class="field-label">Tema</legend>
        <button
          v-for="value in TEXT_TOPICS"
          :key="value"
          type="button"
          class="topic"
          :class="{ on: value === topic }"
          :aria-pressed="value === topic"
          @click="topic = value"
        >
          {{ TEXT_TOPIC_LABELS[value] }}
        </button>
      </fieldset>

      <div>
        <span class="field-label">Tamanho</span>
        <SegmentedSwitch v-model="length" :options="lengthOptions" label="Tamanho do texto" class="length" />
      </div>

      <p v-if="writeError" role="alert" class="text-sm text-error">
        {{ writeError }}
      </p>

      <div class="actions">
        <UButton type="submit" :loading="writing" icon="i-lucide-sparkles">
          {{ writing ? 'Escrevendo no seu nível…' : 'Escrever e abrir no leitor' }}
        </UButton>
        <NuxtLink to="/fontes" class="paste">ou cole um texto seu</NuxtLink>
      </div>
    </form>
  </section>
</template>

<style scoped>
.wrap { max-width: min(52rem, 100%); margin: 0 auto; }
.back { display: inline-block; margin-bottom: 12px; text-decoration: none; }
.back:hover { color: var(--tinta); }
.write { display: flex; flex-direction: column; gap: 18px; }
.intro { font-size: 0.8125rem; line-height: 1.6; color: var(--fumaca); }
.field-label { display: block; margin-bottom: 8px; font-size: 0.8125rem; font-weight: 500; }
.topics { display: flex; flex-wrap: wrap; gap: 8px; border: 0; padding: 0; margin: 0; }
.topic {
  padding: 6px 14px; border: 1px solid var(--nevoa); border-radius: 999px; background: none;
  color: var(--fumaca); font-family: inherit; font-size: 0.8125rem; cursor: pointer; transition: .15s;
}
.topic:hover { color: var(--tinta); border-color: var(--cinza); }
.topic.on { background: var(--tinta); border-color: var(--tinta); color: var(--papel); }
.length { max-width: 420px; }
.actions { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.paste { font-size: 0.8125rem; color: var(--fumaca); }
.paste:hover { color: var(--tinta); }
</style>
