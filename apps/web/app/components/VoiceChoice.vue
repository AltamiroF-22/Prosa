<script setup lang="ts">
import type { SelectItem } from '@nuxt/ui'
import type { AudioVoicesView, LanguageAdapter, VoiceFit, VoiceOption } from '@prosa/shared'

/**
 * A voz gerada de um idioma (tela Configurações): a lista vem da conta da
 * chave em uso (a do usuário ou a do app). "Ouvir" gera a frase de amostra
 * do idioma com a voz que está no seletor; escolher salva na hora.
 */
const props = defineProps<{
  adapter: LanguageAdapter
  /** Muda quando a chave de voz muda: a lista é de outra conta. */
  reload: number
}>()

const audioApi = useAudioApi()
const toast = useToast()

/** Valor do seletor para "a voz padrão do app" (o seletor não aceita valor vazio). */
const DEFAULT = '__padrao__'

const GROUPS: Record<VoiceFit, string> = {
  nativa: 'Nativas do idioma',
  verificada: 'Verificadas no idioma',
  outra: 'Outras (sotaque de fora)',
}

const GENDERS: Record<string, string> = {
  female: 'feminina',
  male: 'masculina',
  neutral: 'neutra',
}

const ERRORS: Record<string, string> = {
  nao_configurado: 'Sem chave de voz: cadastre a sua acima para escolher entre as vozes da sua conta.',
  chave_invalida:
    'A ElevenLabs não deixou listar as vozes. Se a chave tem permissões restritas, libere Voices → Read.',
  sem_credito: 'A chave de voz está sem crédito.',
  limite_provedor: 'A ElevenLabs está ocupada. Tente de novo em instantes.',
  provedor_fora: 'A ElevenLabs não respondeu. Tente de novo em instantes.',
}

const view = ref<AudioVoicesView | null>(null)
const loadError = ref('')
const choice = ref(DEFAULT)
const saving = ref(false)
const playing = ref(false)
const sampleError = ref('')
let player: HTMLAudioElement | null = null

function describe(voice: VoiceOption) {
  return [voice.gender ? (GENDERS[voice.gender] ?? voice.gender) : null, voice.accent]
    .filter(Boolean)
    .join(' · ')
}

const items = computed<SelectItem[]>(() => {
  const current = view.value
  if (!current) return []
  const list: SelectItem[] = [{ label: 'Padrão do app', value: DEFAULT }]

  // a escolhida que a conta atual não tem continua visível no seletor
  const selected = current.selected
  if (selected && !current.voices.some((voice) => voice.id === selected.id)) {
    list.push({ label: selected.name, value: selected.id, description: 'fora da conta da chave atual' })
  }

  for (const fit of Object.keys(GROUPS) as VoiceFit[]) {
    const voices = current.voices.filter((voice) => voice.fit === fit)
    if (voices.length === 0) continue
    list.push({ type: 'label', label: GROUPS[fit] })
    for (const voice of voices) {
      list.push({ label: voice.name, value: voice.id, description: describe(voice) || undefined })
    }
  }
  return list
})

const source = computed(() => {
  if (view.value?.keyOwner === 'user') return 'Vozes da sua conta da ElevenLabs.'
  if (view.value?.keyOwner === 'app') {
    return 'Vozes da conta do app. Com a sua chave, aparecem as vozes da sua conta.'
  }
  return ''
})

async function load() {
  loadError.value = ''
  try {
    view.value = await audioApi.voices(props.adapter.code)
    choice.value = view.value.selected?.id ?? DEFAULT
  } catch (cause) {
    loadError.value = apiErrorMessage(cause)
  }
}

onMounted(load)
watch(() => props.reload, load)
onBeforeUnmount(() => player?.pause())

async function choose(value: string) {
  if (!view.value || value === (view.value.selected?.id ?? DEFAULT)) return
  saving.value = true
  try {
    view.value =
      value === DEFAULT
        ? await audioApi.resetVoice(props.adapter.code)
        : await audioApi.saveVoice(props.adapter.code, value)
    toast.add({ title: `Voz de ${props.adapter.label} salva.` })
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    choice.value = view.value?.selected?.id ?? DEFAULT
    saving.value = false
  }
}

/** Gera a frase de amostra com a voz do seletor (passa pelo cache e pelos limites). */
async function listen() {
  const current = view.value
  if (!current?.provider) return
  const voiceId = choice.value === DEFAULT ? current.defaultVoiceId : choice.value
  if (!voiceId) return

  sampleError.value = ''
  playing.value = true
  player?.pause()
  try {
    const clip = await audioApi.clip(props.adapter.voiceSample, props.adapter.code, {
      provider: current.provider,
      voiceId,
    })
    player = new Audio(clip.url)
    await player.play()
  } catch (cause) {
    sampleError.value = apiErrorMessage(cause, {
      503: 'Não deu para gerar a amostra com essa voz agora.',
    })
  } finally {
    playing.value = false
  }
}
</script>

<template>
  <div class="row">
    <div class="lang" :lang="adapter.locale">
      {{ adapter.label }}
    </div>

    <p v-if="loadError" role="alert" class="text-sm text-error">
      {{ loadError }}
    </p>

    <template v-else-if="view">
      <div class="pick">
        <USelect
          :model-value="choice"
          :items="items"
          :disabled="saving"
          :aria-label="`Voz de ${adapter.label}`"
          class="w-full"
          @update:model-value="choose(String($event))"
        />
        <UButton
          size="sm"
          variant="outline"
          :loading="playing"
          :disabled="!view.provider || (choice === DEFAULT && !view.defaultVoiceId)"
          @click="listen"
        >
          Ouvir
        </UButton>
      </div>
      <p v-if="view.error" class="note">
        {{ ERRORS[view.error] ?? 'Não deu para listar as vozes agora.' }}
      </p>
      <p v-else class="note">
        {{ source }}
      </p>
      <p v-if="sampleError" role="alert" class="text-sm text-error">
        {{ sampleError }}
      </p>
    </template>
  </div>
</template>

<style scoped>
.row { display: flex; flex-direction: column; gap: 8px; }
.row + .row { border-top: 1px solid var(--nevoa); padding-top: 14px; }
.lang { font-size: 0.875rem; color: var(--tinta); font-weight: 500; }
.pick { display: flex; gap: 8px; align-items: center; }
.note { font-size: 0.75rem; color: var(--cinza); }
</style>
