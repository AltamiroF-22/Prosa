<script setup lang="ts">
import { listLanguageAdapters, type AiSettingsView, type AudioSettingsView } from '@prosa/shared'

useHead({ title: 'Configurações — Prosa' })

const audioApi = useAudioApi()
const aiApi = useAiApi()
const toast = useToast()

const audio = ref<AudioSettingsView | null>(null)
const ai = ref<AiSettingsView | null>(null)
const loadError = ref('')
const choosing = ref(false)

const adapters = listLanguageAdapters()
/** Sobe quando a chave de voz muda: as vozes passam a vir de outra conta. */
const keyVersion = ref(0)

/** Onde achar a chave de cada IA, e como ela começa. */
const AI_KEYS: Record<string, { hint: string; placeholder: string }> = {
  anthropic: { hint: 'console.anthropic.com → API Keys', placeholder: 'sk-ant-…' },
  openai: { hint: 'platform.openai.com → API keys', placeholder: 'sk-…' },
}

const usd = (value: number) =>
  value.toLocaleString('pt-BR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

const aiItems = computed(() =>
  (ai.value?.providers ?? []).map((provider) => ({ label: provider.label, value: provider.name }))
)

/** Quem responde agora, em palavras. */
const aiNow = computed(() => {
  const current = ai.value
  if (!current) return ''
  if (!current.active) {
    return 'Sem IA agora: o app não tem chave de reserva. Cadastre a sua para a análise do sentido; sem ela, você escolhe o sentido à mão.'
  }
  const label = current.providers.find((p) => p.name === current.active!.provider)?.label
  if (current.active.keyOwner === 'user') return `Agora responde ${label}, com a sua chave.`
  const chosen = current.providers.find((p) => p.name === current.provider)
  const fallback = chosen && current.active.provider !== chosen.name
    ? ` (${chosen.label} não tem chave sua nem do app)`
    : ''
  return (
    `Agora responde ${label}, com a chave do app${fallback}: até ` +
    `${usd(current.appKeyDailyLimitUsd)} por dia. Hoje: ${usd(current.appKeyUsedTodayUsd)}.`
  )
})

async function load() {
  loadError.value = ''
  try {
    ;[audio.value, ai.value] = await Promise.all([audioApi.settings(), aiApi.settings()])
  } catch (cause) {
    loadError.value = apiErrorMessage(cause)
  }
}

onMounted(load)

async function saveVoiceKey(apiKey: string) {
  audio.value = await audioApi.saveKey('elevenlabs', apiKey)
  keyVersion.value++
}

async function removeVoiceKey() {
  audio.value = await audioApi.deleteKey('elevenlabs')
  keyVersion.value++
}

async function saveAiKey(provider: string, apiKey: string) {
  ai.value = await aiApi.saveKey(provider, apiKey)
}

async function removeAiKey(provider: string) {
  ai.value = await aiApi.deleteKey(provider)
}

async function chooseAi(provider: string) {
  if (!ai.value || provider === ai.value.provider) return
  choosing.value = true
  try {
    ai.value = await aiApi.choose(provider)
    toast.add({ title: 'IA escolhida.' })
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    choosing.value = false
  }
}
</script>

<template>
  <section>
    <p v-if="loadError" role="alert" class="text-sm text-error">
      {{ loadError }}
    </p>

    <div v-else-if="audio && ai" class="grid">
      <section class="card wide levels" aria-label="Nível por idioma">
        <div class="lbl">
          Nível por idioma
        </div>
        <p>
          O nível escolhe quanto apoio o app dá em cada idioma: o iniciante tem todos os apoios e
          menos frases novas por dia; o avançado, nenhum. Cada apoio também se liga e desliga à mão.
        </p>
        <LanguageLevel v-for="adapter in adapters" :key="adapter.code" :adapter="adapter" />
      </section>

      <ProviderKeyCard
        title="Voz · ElevenLabs"
        :key-view="audio.elevenlabs"
        hint="elevenlabs.io → Settings → API Keys"
        placeholder="sk_…"
        unavailable="Não deu para conferir a chave na ElevenLabs agora. Tente de novo em instantes."
        :save="saveVoiceKey"
        :remove="removeVoiceKey"
      >
        <p>
          O áudio das palavras e das frases é gerado no servidor, com vozes nativas. Com a sua
          chave da ElevenLabs, o gasto sai da sua conta e não há limite do app. A chave fica cifrada
          no servidor e nunca volta para o navegador.
        </p>
      </ProviderKeyCard>

      <aside class="card how">
        <div class="lbl">
          Voz sem chave própria
        </div>
        <p v-if="audio.appKeyAvailable">
          Você usa a chave do app, até <b>{{ audio.appKeyDailyLimit.toLocaleString('pt-BR') }}</b>
          caracteres gerados por dia. Hoje: <b>{{ audio.appKeyUsedToday.toLocaleString('pt-BR') }}</b>.
          O que já foi gerado toca de novo sem contar.
        </p>
        <p v-else>
          O app não tem chave de reserva: sem a sua, o áudio vem das gravações humanas (palavras em
          mandarim) e da voz do navegador.
        </p>
      </aside>

      <section class="card wide ai" aria-label="IA">
        <div class="lbl">
          IA
        </div>
        <p>
          A IA analisa o sentido das palavras que você marca no leitor e explica cada uma. Ela nunca
          decide quando um card volta. Com a sua chave, o gasto sai da sua conta e não há limite do
          app; sem chave sua, vale a do app.
        </p>
        <URadioGroup
          :model-value="ai.provider"
          :items="aiItems"
          :disabled="choosing"
          legend="IA que o app usa"
          orientation="horizontal"
          @update:model-value="chooseAi(String($event))"
        />
        <p class="now">
          {{ aiNow }}
        </p>
      </section>

      <ProviderKeyCard
        v-for="provider in ai.providers"
        :key="provider.name"
        :title="provider.label"
        :key-view="provider.key"
        :hint="AI_KEYS[provider.name]?.hint ?? ''"
        :placeholder="AI_KEYS[provider.name]?.placeholder ?? ''"
        :unavailable="`Não deu para conferir a chave em ${provider.label} agora. Tente de novo em instantes.`"
        :save="(apiKey: string) => saveAiKey(provider.name, apiKey)"
        :remove="() => removeAiKey(provider.name)"
      >
        <p>
          A chave fica cifrada no servidor e nunca volta para o navegador.
          <template v-if="provider.name === ai.provider">
            É a IA que você escolheu.
          </template>
        </p>
      </ProviderKeyCard>

      <section class="card wide voices" aria-label="Vozes">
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
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.wide { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 14px; }
.how p, .wide > p { font-size: 0.8125rem; color: var(--fumaca); max-width: 60ch; }
.how p { margin-top: 12px; }
.how b { color: var(--tinta); font-weight: 500; }
.ai .now { color: var(--tinta); }

@media (max-width: 900px) {
  .grid { grid-template-columns: 1fr; }
}
</style>
