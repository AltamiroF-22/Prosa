<script setup lang="ts">
import {
  KNOWLEDGE_ANSWERS,
  KNOWLEDGE_ANSWER_LABELS,
  LANGUAGE_LEVEL_LABELS,
  LEVEL_OF_ANSWER,
  getLanguageAdapter,
  type KnowledgeAnswer,
  type LanguageCode,
} from '@prosa/shared'

/**
 * A pergunta curta da primeira vez num idioma (VUL-44): "Quanto você já
 * sabe?". A resposta dá o nível, que liga os andaimes. "Depois" só adia até
 * a página abrir de novo; o nível também se escolhe em Configurações.
 */
const preferences = usePreferencesStore()
const store = useLanguageSettingsStore()
const scaffolds = useScaffolds()
const toast = useToast()

const postponed = ref(new Set<LanguageCode>())
const saving = ref(false)

const adapter = computed(() => getLanguageAdapter(preferences.language))

const open = computed({
  get: () => scaffolds.needsLevel.value && !postponed.value.has(preferences.language),
  set: (value: boolean) => {
    if (!value) postpone()
  },
})

function postpone() {
  postponed.value = new Set([...postponed.value, preferences.language])
}

async function answer(choice: KnowledgeAnswer) {
  const level = LEVEL_OF_ANSWER[choice]
  saving.value = true
  try {
    await store.update(preferences.language, { level })
    toast.add({
      title: `Nível: ${LANGUAGE_LEVEL_LABELS[level].toLowerCase()}.`,
      description: 'Dá para mudar o nível e cada apoio em Configurações.',
    })
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="`Quanto você já sabe de ${adapter.ptName}?`"
    description="Com isso o app escolhe quanto apoio dar. Você muda quando quiser."
  >
    <template #body>
      <div class="answers" role="group" aria-label="Quanto você já sabe">
        <UButton
          v-for="choice in KNOWLEDGE_ANSWERS"
          :key="choice"
          color="neutral"
          variant="outline"
          size="lg"
          block
          :disabled="saving"
          @click="answer(choice)"
        >
          {{ KNOWLEDGE_ANSWER_LABELS[choice] }}
        </UButton>
      </div>
    </template>
    <template #footer>
      <UButton color="neutral" variant="ghost" :disabled="saving" @click="postpone">
        Depois
      </UButton>
    </template>
  </UModal>
</template>

<style scoped>
.answers { display: flex; flex-direction: column; gap: 8px; }
</style>
