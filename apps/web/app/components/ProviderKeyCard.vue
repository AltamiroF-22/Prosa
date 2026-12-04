<script setup lang="ts">
import type { ProviderKeyView } from '@prosa/shared'

/**
 * A chave de um provedor que o usuário traz (BYOK), na tela Configurações:
 * colar e salvar, ou, depois de salva, só os 4 últimos caracteres, com
 * Trocar e Remover. A chave nunca volta do servidor.
 */
const props = defineProps<{
  title: string
  keyView: ProviderKeyView
  /** Onde achar a chave no site do provedor. */
  hint: string
  placeholder: string
  /** Mensagem quando o provedor não respondeu ao conferir (503). */
  unavailable: string
  save: (apiKey: string) => Promise<void>
  remove: () => Promise<void>
}>()

const toast = useToast()
const apiKey = ref('')
const editing = ref(false)
const saving = ref(false)
const saveError = ref('')

const updatedAt = computed(() =>
  props.keyView.updatedAt ? new Date(props.keyView.updatedAt).toLocaleDateString('pt-BR') : ''
)

async function submit() {
  saveError.value = ''
  saving.value = true
  try {
    await props.save(apiKey.value)
    apiKey.value = ''
    editing.value = false
    toast.add({ title: 'Chave salva.' })
  } catch (cause) {
    saveError.value = apiErrorMessage(cause, { 503: props.unavailable })
  } finally {
    saving.value = false
  }
}

async function removeKey() {
  saving.value = true
  try {
    await props.remove()
    toast.add({ title: 'Chave removida.' })
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="card key-card" :aria-label="`Chave · ${title}`" @submit.prevent="submit">
    <div class="lbl">
      {{ title }}
    </div>
    <div class="about">
      <slot />
    </div>

    <div v-if="keyView.hasKey && !editing" class="saved">
      <span class="key">•••• {{ keyView.last4 }}</span>
      <span class="when">salva em {{ updatedAt }}</span>
      <div class="acts">
        <UButton size="sm" variant="outline" :disabled="saving" @click="editing = true">
          Trocar
        </UButton>
        <UButton size="sm" variant="ghost" :loading="saving" @click="removeKey">
          Remover
        </UButton>
      </div>
    </div>

    <template v-else>
      <UFormField label="Chave da API" name="apiKey" :hint="hint">
        <UInput
          v-model="apiKey"
          type="password"
          autocomplete="off"
          required
          minlength="8"
          maxlength="512"
          :placeholder="placeholder"
          class="w-full"
        />
      </UFormField>
      <p v-if="saveError" role="alert" class="text-sm text-error">
        {{ saveError }}
      </p>
      <div class="acts">
        <UButton type="submit" :loading="saving">
          Salvar chave
        </UButton>
        <UButton v-if="editing" variant="ghost" @click="editing = false">
          Cancelar
        </UButton>
      </div>
    </template>
  </form>
</template>

<style scoped>
.key-card { display: flex; flex-direction: column; gap: 14px; }
.about :deep(p) { font-size: 0.8125rem; color: var(--fumaca); max-width: 60ch; }
.saved { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.key { font-family: var(--font-mono); font-size: 0.875rem; color: var(--tinta); }
.when { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--cinza); }
.acts { display: flex; gap: 6px; flex-wrap: wrap; }
.saved .acts { margin-left: auto; }
</style>
