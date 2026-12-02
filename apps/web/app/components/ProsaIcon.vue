<script setup lang="ts">
import type { IconName } from '~/utils/menu'

// Ícones do protótipo (docs/mock), desenhados em uma grade de 16px.
defineProps<{ name: IconName }>()
</script>

<template>
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <g
      v-if="name !== 'video'"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <template v-if="name === 'hoje'">
        <rect x="2" y="3" width="12" height="11" rx="2" />
        <path d="M2 6.5h12M5.5 2v2.4M10.5 2v2.4" />
      </template>
      <template v-else-if="name === 'sessao'">
        <path d="M2.5 5.5h11M4 5.5v7h8v-7M6.5 12.5v-3h3v3" />
        <path d="M2 5.5 8 2l6 3.5" />
      </template>
      <template v-else-if="name === 'percepcao'">
        <path
          d="M5 6a3 3 0 1 1 6 0c0 1.6-1.2 2.2-1.8 3-.5.7-.4 1.6-.4 2.3 0 1-.8 1.7-1.7 1.7-.9 0-1.6-.6-1.8-1.4"
        />
      </template>
      <template v-else-if="name === 'fontes'">
        <circle cx="8" cy="8" r="5.6" />
        <path d="M2.4 8h11.2M8 2.4c-2 2-2 9.2 0 11.2M8 2.4c2 2 2 9.2 0 11.2" />
      </template>
      <template v-else-if="name === 'leitor'">
        <path
          d="M8 4.2C6.8 3.2 5.2 2.8 2.6 2.8v9.6c2.6 0 4.2.4 5.4 1.4 1.2-1 2.8-1.4 5.4-1.4V2.8c-2.6 0-4.2.4-5.4 1.4zM8 4.2v9.6"
        />
      </template>
      <template v-else-if="name === 'revisao'">
        <rect x="2.5" y="3.5" width="11" height="9" rx="2" />
        <path d="M5.5 6.5h5M5.5 9.5h3" />
      </template>
      <template v-else-if="name === 'baralhos'">
        <rect x="4.5" y="2.5" width="9" height="11" rx="1.6" />
        <path d="M2.5 4.5v8a1.5 1.5 0 0 0 1.5 1.5h6" />
      </template>
      <template v-else-if="name === 'config'">
        <circle cx="8" cy="8" r="2.2" />
        <path
          d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4 5 11M11 5l1.4-1.4"
        />
      </template>
    </g>
    <path v-else d="M5 3.2v9.6l7.5-4.8z" fill="currentColor" />
  </svg>
</template>
