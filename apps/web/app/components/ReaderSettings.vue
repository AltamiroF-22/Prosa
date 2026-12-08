<script setup lang="ts">
/**
 * O "Aa" do leitor: tamanho da letra, entrelinha, fonte, alinhamento e
 * páginas por vez. Muda na hora, e o livro guarda a página em que se estava.
 */
const { settings, bigger, smaller, reset } = useReaderSettings()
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
.foot { display: flex; justify-content: flex-end; margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--nevoa); }
/* no popover a pílula fica sempre em linha, mesmo na tela estreita */
.settings :deep(.switch) { flex-direction: row; }
</style>
