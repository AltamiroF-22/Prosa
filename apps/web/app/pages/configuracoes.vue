<script setup lang="ts">
import { listLanguageAdapters, type AudioSettingsView } from '@prosa/shared'

useHead({ title: 'Configurações — Prosa' })

const session = useSessionStore()
const audioApi = useAudioApi()
const toast = useToast()

const settings = ref<AudioSettingsView | null>(null)
const loadError = ref('')
const apiKey = ref('')
const editing = ref(false)
const saving = ref(false)
const saveError = ref('')

const adapters = listLanguageAdapters()
/** Sobe quando a chave muda: as vozes passam a vir de outra conta. */
const keyVersion = ref(0)

const updatedAt = computed(() => {
  const value = settings.value?.elevenlabs.updatedAt
  return value ? new Date(value).toLocaleDateString('pt-BR') : ''
})

async function load() {
  loadError.value = ''
  try {
    settings.value = await audioApi.settings()
  } catch (cause) {
    loadError.value = apiErrorMessage(cause)
  }
}

onMounted(load)

async function save() {
  saveError.value = ''
  saving.value = true
  try {
    settings.value = await audioApi.saveKey('elevenlabs', apiKey.value)
    apiKey.value = ''
    editing.value = false
    keyVersion.value++
    toast.add({ title: 'Chave salva.' })
  } catch (cause) {
    saveError.value = apiErrorMessage(cause, {
      503: 'Não deu para conferir a chave na ElevenLabs agora. Tente de novo em instantes.',
    })
  } finally {
    saving.value = false
  }
}

async function remove() {
  saving.value = true
  try {
    settings.value = await audioApi.deleteKey('elevenlabs')
    keyVersion.value++
    toast.add({ title: 'Chave removida.' })
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section>
    <PageHead label="Configurações" :title="session.user?.fullName || session.user?.email || 'Sua conta'">
      Suas configurações: a chave de voz, que vale para todos os idiomas, e a voz de cada idioma.
    </PageHead>

    <p v-if="loadError" role="alert" class="text-sm text-error">
      {{ loadError }}
    </p>

    <div v-else-if="settings" class="grid">
      <form class="card voice" aria-label="Chave de voz" @submit.prevent="save">
        <div class="lbl">
          Voz · ElevenLabs
        </div>
        <p>
          O áudio das palavras e das frases é gerado no servidor, com vozes nativas. Com a sua
          chave da ElevenLabs, o gasto sai da sua conta e não há limite do app. A chave fica cifrada
          no servidor e nunca volta para o navegador.
        </p>

        <div v-if="settings.elevenlabs.hasKey && !editing" class="saved">
          <span class="key">•••• {{ settings.elevenlabs.last4 }}</span>
          <span class="when">salva em {{ updatedAt }}</span>
          <div class="acts">
            <UButton size="sm" variant="outline" :disabled="saving" @click="editing = true">
              Trocar
            </UButton>
            <UButton size="sm" variant="ghost" :loading="saving" @click="remove">
              Remover
            </UButton>
          </div>
        </div>

        <template v-else>
          <UFormField
            label="Chave da API"
            name="apiKey"
            hint="elevenlabs.io → Settings → API Keys"
          >
            <UInput
              v-model="apiKey"
              type="password"
              autocomplete="off"
              required
              minlength="8"
              maxlength="256"
              placeholder="sk_…"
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

      <aside class="card how">
        <div class="lbl">
          Sem chave própria
        </div>
        <p v-if="settings.appKeyAvailable">
          Você usa a chave do app, até <b>{{ settings.appKeyDailyLimit.toLocaleString('pt-BR') }}</b>
          caracteres gerados por dia. Hoje: <b>{{ settings.appKeyUsedToday.toLocaleString('pt-BR') }}</b>.
          O que já foi gerado toca de novo sem contar.
        </p>
        <p v-else>
          O app não tem chave de reserva: sem a sua, o áudio vem das gravações humanas (palavras em
          mandarim) e da voz do navegador.
        </p>
      </aside>

      <section class="card voices" aria-label="Vozes">
        <div class="lbl">
          Vozes
        </div>
        <p>
          A voz que lê as palavras e os textos de cada idioma. Ouça a amostra antes de escolher: as
          nativas do idioma vêm primeiro. Para uma voz nativa da biblioteca da ElevenLabs, adicione
          a voz à sua conta lá (Voices → Add to My Voices), com a sua chave cadastrada acima, e ela
          aparece aqui.
        </p>
        <VoiceChoice
          v-for="adapter in adapters"
          :key="adapter.code"
          :adapter="adapter"
          :reload="keyVersion"
        />
      </section>
    </div>
  </section>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: 1.4fr 1fr; gap: 14px; }
.voice { display: flex; flex-direction: column; gap: 14px; }
.voices { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 14px; }
.voice p, .how p, .voices > p { font-size: 0.8125rem; color: var(--fumaca); max-width: 60ch; }
.how p { margin-top: 12px; }
.how b { color: var(--tinta); font-weight: 500; }
.saved { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.key { font-family: var(--font-mono); font-size: 0.875rem; color: var(--tinta); }
.when { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--cinza); }
.acts { display: flex; gap: 6px; flex-wrap: wrap; }
.saved .acts { margin-left: auto; }

@media (max-width: 900px) {
  .grid { grid-template-columns: 1fr; }
}
</style>
