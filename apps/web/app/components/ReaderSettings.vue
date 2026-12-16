<script setup lang="ts">
import type { LanguageCode, ReadingOverTextMode } from '@prosa/shared'

/**
 * O "Aa" do leitor: tamanho da letra, entrelinha, fonte, alinhamento e
 * páginas por vez; no mandarim, também o pinyin sobre o texto (VUL-46) e
 * as palavras em cores alternadas (VUL-58); e a tradução embaixo de cada
 * frase (VUL-48).
 * Muda na hora, e o livro guarda a página em que se estava.
 */
const props = defineProps<{ language?: LanguageCode }>()

const { settings, bigger, smaller, reset } = useReaderSettings()
const reading = useReadingOverText(() => props.language)
const toast = useToast()

const readingModes = computed(() => [
  { value: 'novos' as const, label: 'Só o novo' },
  { value: 'sempre' as const, label: 'Sempre' },
  { value: 'nunca' as const, label: 'Nunca' },
])

const readingMode = computed<ReadingOverTextMode>({
  get: () => reading.mode.value,
  set: (mode) => {
    reading.setMode(mode).catch((cause: unknown) => {
      toast.add({ title: apiErrorMessage(cause), color: 'error' })
    })
  },
})
const wordColors = useWordColors(() => props.language)

function setWordColors(on: boolean) {
  wordColors.set(on).catch((cause: unknown) => {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  })
}

const translation = useSentenceTranslation(() => props.language)
const translationModes = [
  { value: 'tocar' as const, label: 'Ao tocar' },
  { value: 'sempre' as const, label: 'Sempre à mostra' },
]
const translationMode = computed({
  get: () => (translation.always.value ? 'sempre' : 'tocar'),
  set: (mode: 'tocar' | 'sempre') => {
    translation.always.value = mode === 'sempre'
  },
})

function setTranslation(on: boolean) {
  translation.set(on).catch((cause: unknown) => {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  })
}

const limits = READER_FONT_SCALE

const lineHeights = [
  { value: 'compacta' as const, label: 'Compacta' },
  { value: 'normal' as const, label: 'Normal' },
  { value: 'folgada' as const, label: 'Folgada' },
]
const fonts = [
  { value: 'sans' as const, label: 'Sem serifa' },
  { value: 'serif' as const, label: 'Com serifa' },
]
const aligns = [
  { value: 'esquerda' as const, label: 'À esquerda' },
  { value: 'justificado' as const, label: 'Justificado' },
]
const pages = [
  { value: 'auto' as const, label: 'Automático' },
  { value: 'uma' as const, label: 'Uma' },
  { value: 'duas' as const, label: 'Duas' },
]
</script>

<template>
  <div class="settings" data-testid="reader-settings">
    <div class="row">
      <span class="lbl">Tamanho da letra</span>
      <div class="size">
        <UButton
          size="xs"
          variant="outline"
          color="neutral"
          aria-label="Diminuir a letra"
          :disabled="settings.fontScale <= limits.min"
          @click="smaller"
        >
          A−
        </UButton>
        <span class="value" aria-live="polite">{{ settings.fontScale }}%</span>
        <UButton
          size="xs"
          variant="outline"
          color="neutral"
          aria-label="Aumentar a letra"
          :disabled="settings.fontScale >= limits.max"
          @click="bigger"
        >
          A+
        </UButton>
      </div>
    </div>

    <div class="row">
      <span class="lbl">Entrelinha</span>
      <SegmentedSwitch v-model="settings.lineHeight" :options="lineHeights" label="Entrelinha" />
    </div>

    <div class="row">
      <span class="lbl">Fonte</span>
      <SegmentedSwitch v-model="settings.font" :options="fonts" label="Fonte" />
    </div>

    <div class="row">
      <span class="lbl">Alinhamento</span>
      <SegmentedSwitch v-model="settings.align" :options="aligns" label="Alinhamento" />
    </div>

    <div class="row">
      <span class="lbl">Páginas por vez</span>
      <SegmentedSwitch v-model="settings.pages" :options="pages" label="Páginas por vez" />
    </div>

    <div v-if="reading.available.value" class="row" data-testid="reading-over-text">
      <span class="lbl">{{ reading.name.value.charAt(0).toUpperCase() + reading.name.value.slice(1) }} sobre o texto</span>
      <SegmentedSwitch v-model="readingMode" :options="readingModes" :label="`${reading.name.value} sobre o texto`" />
      <p class="hint">
        Só o novo: o {{ reading.name.value }} some dos caracteres que você já sabe. Tocar na palavra mostra o dela.
      </p>
    </div>

    <div v-if="wordColors.available.value" class="row" data-testid="word-colors">
      <USwitch
        :model-value="wordColors.on.value"
        label="Palavras em cores alternadas"
        @update:model-value="setWordColors"
      />
      <p class="hint">
        A cor troca de palavra em palavra, para ver onde cada uma começa e termina.
      </p>
    </div>

    <div v-if="translation.available.value" class="row" data-testid="sentence-translation">
      <USwitch
        :model-value="translation.on.value"
        label="Tradução embaixo de cada frase"
        @update:model-value="setTranslation"
      />
      <SegmentedSwitch
        v-if="translation.on.value"
        v-model="translationMode"
        class="mt-2"
        :options="translationModes"
        label="Quando mostrar a tradução"
      />
      <p class="hint">
        Em português, pela IA. Ao tocar: tente ler primeiro e toque em “ver tradução” (ou T na palavra). Não conta como ajuda.
      </p>
    </div>

    <div class="foot">
      <UButton size="xs" variant="ghost" color="neutral" @click="reset">
        Voltar ao padrão
      </UButton>
    </div>
  </div>
</template>

<style scoped>
.settings { padding: 14px 16px; width: 300px; max-width: calc(100vw - 2rem); }
.row + .row { margin-top: 14px; }
.row .lbl { display: block; margin-bottom: 7px; }
.size { display: flex; align-items: center; gap: 10px; }
.size .value { min-width: 3.2em; text-align: center; font-family: var(--font-mono); font-size: 0.75rem; color: var(--tinta); }
.hint { margin-top: 6px; font-size: 0.6875rem; line-height: 1.4; color: var(--cinza); }
.foot { display: flex; justify-content: flex-end; margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--nevoa); }
/* no popover a pílula fica sempre em linha, mesmo na tela estreita */
.settings :deep(.switch) { flex-direction: row; }
</style>
