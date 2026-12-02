import { defineConfig } from 'vitest/config'
import { defineVitestProject } from '@nuxt/test-utils/config'

export default defineConfig({
  test: {
    projects: [
      await defineVitestProject({
        test: {
          name: 'nuxt',
          include: ['test/nuxt/*.{test,spec}.ts'],
          environment: 'nuxt',
          // a primeira subida do Nuxt (Vite frio) passa dos 10 s padrão
          hookTimeout: 30_000,
        },
      }),
    ],
  },
})
