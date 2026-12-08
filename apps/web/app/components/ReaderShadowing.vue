<script setup lang="ts">
import type { ShadowingMode, useShadowing } from '~/composables/useShadowing'

/**
 * A barra do shadowing no leitor: em que frase está, o que fazer agora e
 * os botões de cada passo (seguir, repetir, mais devagar, comparar de novo).
 */
const props = defineProps<{
  shadowing: ReturnType<typeof useShadowing>
}>()

const MODES: { value: ShadowingMode; label: string }[] = [
  { value: 'eco', label: 'Repetir depois' },
  { value: 'sombra', label: 'Junto com a voz' },
]

const s = props.shadowing
const phase = computed(() => s.phase.value)
const last = computed(() => s.index.value >= s.count.value - 1)
const times = computed(() => s.takes.value[s.index.value] ?? 0)

const mode = computed({
  get: () => s.mode.value,
  set: (value: ShadowingMode) => {
    s.mode.value = value
  },
})

const STATUS = computed(() => {
  switch (phase.value) {
    case 'carregando':
      return 'Preparando as frases…'
    case 'ouvindo':
      return s.mode.value === 'sombra' && !s.noMic.value ? 'Fale junto com a voz.' : 'Ouça a frase inteira.'
    case 'gravando':
      return 'Repita a frase em voz alta.'
    case 'comparando':
      return 'A voz, depois você.'
    case 'escolha':
      if (s.noMic.value) return 'Microfone indisponível: confira a permissão do navegador. Dá para seguir só ouvindo.'
      return last.value ? 'Fim do texto. Repita a frase ou escolha outra no menu da palavra.' : 'Siga, repita ou vá mais devagar.'
    default:
      return ''
  }
})
</script>

<template>
  <div class="shadowing" role="region" aria-label="Shadowing">
    <div class="top">
      <span class="lbl">
        Shadowing<template v-if="s.count.value > 0"> · frase {{ s.index.value + 1 }} de {{ s.count.value }}</template>
        <template v-if="times > 0"> · treinada {{ times }}×</template>
        <template v-if="s.slow.value"> · devagar</template>
      </span>
      <UButton size="xs" variant="ghost" color="neutral" @click="s.stop()">
        Sair
      </UButton>
    </div>

    <p class="status" :class="{ rec: phase === 'gravando' }" aria-live="polite">
      <i v-if="phase === 'gravando'" class="dot" aria-hidden="true" />{{ STATUS }}
    </p>

    <div class="actions">
      <template v-if="phase === 'gravando'">
        <UButton size="sm" @click="s.finishTake()">
          Terminei
        </UButton>
      </template>
      <template v-else-if="phase === 'escolha'">
        <UButton size="sm" variant="outline" :disabled="s.index.value === 0" @click="s.previous()">
          Anterior
        </UButton>
        <UButton size="sm" variant="outline" @click="s.repeat()">
          Repetir
        </UButton>
        <UButton v-if="s.hasTake.value" size="sm" variant="outline" @click="s.compare()">
          Comparar de novo
        </UButton>
        <UButton size="sm" :disabled="last" @click="s.next()">
          Próxima
        </UButton>
      </template>
      <span v-else class="hint">{{ phase === 'carregando' ? '' : 'espere a vez' }}</span>
    </div>

    <div class="options">
      <SegmentedSwitch v-model="mode" :options="MODES" label="Quando repetir" />
      <UButton
        size="xs"
        :variant="s.slow.value ? 'solid' : 'outline'"
        :icon="s.slow.value ? 'i-lucide-check' : undefined"
        :aria-pressed="s.slow.value"
        :disabled="phase === 'carregando'"
        @click="s.toggleSlow()"
      >
        Mais devagar
      </UButton>
    </div>
    <p class="note">
      A gravação fica só nesta aba.<template v-if="mode === 'sombra'"> Junto com a voz, use fone de ouvido.</template>
      O modo vale da próxima vez que a frase tocar; a velocidade, na hora.
    </p>
  </div>
</template>

<style scoped>
.shadowing {
  position: sticky; top: 12px; z-index: 2;
  border: 1px solid var(--nevoa); border-radius: 12px; padding: 10px 15px 12px; margin-bottom: 20px;
  background: var(--sup);
}
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.status { margin-top: 6px; font-size: 0.875rem; color: var(--tinta); }
.status .dot {
  display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 8px; vertical-align: 1px;
  background: var(--mk-trava); animation: rec 1.2s ease-in-out infinite;
}
@keyframes rec { 50% { opacity: .3; } }
@media (prefers-reduced-motion: reduce) { .status .dot { animation: none; } }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; min-height: 32px; }
.actions .hint { font-size: 0.7188rem; color: var(--cinza); }
.options { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 12px; }
.options :deep(.switch) { width: 260px; }
.note { margin-top: 8px; font-size: 0.7188rem; color: var(--cinza); }

@media (max-width: 780px) {
  .options :deep(.switch) { width: 100%; flex-direction: row; }
}
</style>
