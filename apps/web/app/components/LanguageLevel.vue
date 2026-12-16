<script setup lang="ts">
import {
  LANGUAGE_LEVELS,
  LANGUAGE_LEVEL_LABELS,
  MAX_NEW_PER_DAY,
  SCAFFOLD_PLACES,
  scaffoldLabel,
  type LanguageAdapter,
  type LanguageLevel,
  type Scaffold,
} from '@prosa/shared'
import type { LanguageSettingsChange } from '~/composables/useLanguageSettingsApi'

/**
 * O nível de um idioma em Configurações (VUL-44): o nível, o limite de
 * frases novas por dia e cada andaime, ligado ou desligado. O nível só
 * escolhe os padrões; trocar o nível volta os andaimes ao padrão dele.
 */
const props = defineProps<{ adapter: LanguageAdapter }>()

const store = useLanguageSettingsStore()
const scaffolds = useScaffolds(() => props.adapter.code)
const toast = useToast()
const saving = ref(false)

const view = scaffolds.settings

const levelItems = LANGUAGE_LEVELS.map((level) => ({
  label: LANGUAGE_LEVEL_LABELS[level],
  value: level,
}))

const PLACES = [
  { place: 'leitor', label: 'No leitor' },
  { place: 'revisao', label: 'Na revisão' },
] as const

const groups = computed(() =>
  PLACES.map(({ place, label }) => ({
    label,
    items: props.adapter.scaffolds
      .filter((scaffold) => SCAFFOLD_PLACES[scaffold] === place)
      .map((scaffold) => ({ scaffold, label: scaffoldLabel(scaffold, props.adapter) })),
  })).filter((group) => group.items.length > 0)
)

const newPerDay = ref<number | null>(null)
watch(
  () => view.value?.newPerDay,
  (value) => {
    newPerDay.value = value ?? null
  },
  { immediate: true }
)

async function save(change: LanguageSettingsChange, done = 'Salvo.') {
  saving.value = true
  try {
    await store.update(props.adapter.code, change)
    toast.add({ title: done })
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    saving.value = false
  }
}

function chooseLevel(level: LanguageLevel) {
  if (level === view.value?.level) return
  void save({ level }, 'Nível salvo. Os apoios voltaram ao padrão dele.')
}

function toggle(scaffold: Scaffold, on: boolean) {
  void save({ scaffolds: { [scaffold]: on } })
}

function saveNewPerDay() {
  const value = newPerDay.value
  if (value === null || value === view.value?.newPerDay) return
  void save({ newPerDay: value })
}

function resetNewPerDay() {
  void save({ newPerDay: null })
}
</script>

<template>
  <div class="row" :aria-label="`Nível · ${adapter.label}`" role="group">
    <div class="lang" :lang="adapter.locale">
      {{ adapter.label }}
    </div>

    <p v-if="!view" class="note">
      Carregando…
    </p>

    <template v-else>
      <URadioGroup
        :model-value="view.level ?? undefined"
        :items="levelItems"
        :disabled="saving"
        :legend="`Seu nível em ${adapter.ptName}`"
        orientation="horizontal"
        @update:model-value="chooseLevel($event as LanguageLevel)"
      />
      <p v-if="!view.level" class="note">
        Você ainda não disse quanto sabe: valem os padrões do intermediário.
      </p>

      <div class="limit">
        <UFormField
          label="Frases novas por dia"
          :hint="view.newPerDayChosen ? `o padrão do nível é ${view.defaultNewPerDay}` : 'o padrão do nível'"
        >
          <UInputNumber
            v-model="newPerDay"
            :min="0"
            :max="MAX_NEW_PER_DAY"
            :disabled="saving"
            class="w-32"
            @blur="saveNewPerDay"
            @keydown.enter="saveNewPerDay"
          />
        </UFormField>
        <UButton
          v-if="view.newPerDayChosen"
          size="sm"
          variant="ghost"
          :disabled="saving"
          @click="resetNewPerDay"
        >
          Voltar ao padrão
        </UButton>
      </div>

      <div v-for="group in groups" :key="group.label" class="group">
        <div class="place">
          {{ group.label }}
        </div>
        <div v-for="item in group.items" :key="item.scaffold" class="scaffold">
          <USwitch
            :model-value="view.scaffolds[item.scaffold] === true"
            :label="item.label"
            :disabled="saving"
            @update:model-value="toggle(item.scaffold, $event)"
          />
          <span v-if="view.scaffoldChoices[item.scaffold] !== undefined" class="chosen">
            escolhido por você
          </span>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.row { display: flex; flex-direction: column; gap: 12px; }
.row + .row { border-top: 1px solid var(--nevoa); padding-top: 14px; }
.lang { font-size: 0.875rem; color: var(--tinta); font-weight: 500; }
.note { font-size: 0.75rem; color: var(--cinza); }
.limit { display: flex; align-items: flex-end; gap: 8px; }
.group { display: flex; flex-direction: column; gap: 6px; }
.place { font-size: 0.75rem; color: var(--fumaca); }
.scaffold { display: flex; align-items: center; gap: 10px; }
.chosen { font-size: 0.6875rem; color: var(--cinza); }
</style>
