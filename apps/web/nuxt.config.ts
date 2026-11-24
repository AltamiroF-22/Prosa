// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@pinia/nuxt', '@nuxt/eslint', '@nuxt/test-utils/module'],

  // O app inteiro fica atrás de login: SPA, sem renderização no servidor.
  ssr: false,

  devtools: { enabled: true },

  app: {
    head: {
      htmlAttrs: { lang: 'pt-BR' },
      title: 'Prosa',
      meta: [{ name: 'description', content: 'Prosa — estudo de inglês e mandarim' }],
    },
  },

  css: ['~/assets/css/main.css'],

  colorMode: {
    preference: 'light',
    fallback: 'light',
    storageKey: 'prosa.tema',
  },

  runtimeConfig: {
    public: {
      // Endereço da API. Em produção: NUXT_PUBLIC_API_BASE
      apiBase: 'http://localhost:3333',
    },
  },

  compatibilityDate: '2025-07-15',

  eslint: {
    config: {
      stylistic: false,
    },
  },

  ui: {
    // Só os apelidos de cor que o Prosa usa; o resto da paleta padrão não é gerado.
    theme: {
      colors: ['primary', 'error'],
    },
  },
})
