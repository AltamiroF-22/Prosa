<script setup lang="ts">
import type { LanguageCode } from '@prosa/shared'
import type { Theme } from '~/stores/preferences'

const session = useSessionStore()
const preferences = usePreferencesStore()
const route = useRoute()

/** Tela que ocupa a altura da janela sem rolar (o leitor em forma de livro). */
const fullHeight = computed(() => route.meta.fullHeight === true)

const language = computed<LanguageCode>({
  get: () => preferences.language,
  set: (code) => preferences.setLanguage(code),
})

const theme = computed<Theme>({
  get: () => preferences.theme,
  set: (value) => preferences.setTheme(value),
})

const themes: { value: Theme, label: string }[] = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Escuro' },
]

async function logout() {
  await session.logout()
  await navigateTo('/login')
}
</script>

<template>
  <div class="app" :class="{ 'full-height': fullHeight }">
    <aside class="rail">
      <NuxtLink to="/" class="brand" aria-label="Prosa — início">
        <ProsaMark />
        <span>prosa</span>
      </NuxtLink>

      <SegmentedSwitch
        v-model="language"
        class="lang"
        :options="preferences.languages"
        label="Idioma de estudo"
      />

      <nav class="nav" aria-label="Menu principal">
        <NuxtLink v-for="item in MENU" :key="item.to" :to="item.to" :title="item.label">
          <ProsaIcon class="ic" :name="item.icon" />
          <span>{{ item.label }}</span>
        </NuxtLink>
      </nav>

      <div class="rail-foot">
        <NuxtLink to="/configuracoes" class="settings" title="Configurações da conta">
          <ProsaIcon class="ic" name="config" />
          <span>Configurações</span>
        </NuxtLink>

        <div class="account">
          <span class="who" :title="session.user?.email">
            {{ session.user?.fullName || session.user?.email }}
          </span>
          <button type="button" class="out" @click="logout">
            Sair
          </button>
        </div>

        <SegmentedSwitch v-model="theme" :options="themes" label="Tema" />
      </div>
    </aside>

    <main class="main">
      <slot />
    </main>

    <LevelQuestion />
  </div>
</template>

<style scoped>
/* Barra lateral do protótipo (docs/mock): .app, .rail, .brand, .nav, .rail-foot */
.app { display: grid; grid-template-columns: var(--rail) 1fr; min-height: 100vh; }
.rail {
  border-right: 1px solid var(--nevoa); padding: 22px 16px; display: flex; flex-direction: column;
  position: sticky; top: 0; height: 100vh; background: var(--papel);
}
.brand {
  display: flex; align-items: center; gap: 9px; font-size: 1.0625rem; font-weight: 600;
  letter-spacing: -.03em; padding: 0 8px 22px; color: var(--tinta); text-decoration: none;
}
.lang { margin: 0 0 16px; }

.nav { display: flex; flex-direction: column; gap: 2px; overflow-y: auto; }
.nav a {
  display: flex; align-items: center; gap: 11px; width: 100%; padding: 9px 11px; border-radius: 10px;
  color: var(--fumaca); font-size: 0.875rem; text-decoration: none; transition: background .15s, color .15s;
}
.nav a:hover { background: var(--nevoa); color: var(--tinta); }
.nav a.router-link-exact-active { background: var(--tinta); color: var(--papel); }
.nav a .ic { width: 16px; height: 16px; flex: 0 0 auto; }

.rail-foot { margin-top: auto; padding: 14px 11px 0; border-top: 1px solid var(--nevoa); }
.account { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 14px; }
.settings {
  display: flex; align-items: center; gap: 11px; width: 100%; padding: 9px 11px; margin-bottom: 12px;
  border-radius: 10px; color: var(--fumaca); font-size: 0.875rem; text-decoration: none;
  transition: background .15s, color .15s;
}
.settings:hover { background: var(--nevoa); color: var(--tinta); }
.settings.router-link-exact-active { background: var(--tinta); color: var(--papel); }
.settings .ic { width: 16px; height: 16px; flex: 0 0 auto; }
.who { font-size: 0.75rem; color: var(--fumaca); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.out {
  flex: 0 0 auto; border: 0; background: none; padding: 0; color: var(--tinta); font-family: inherit;
  font-size: 0.75rem; font-weight: 500; cursor: pointer; text-decoration: underline; text-underline-offset: 3px;
}

.main {
  min-width: 0;
  padding: clamp(14px, 1.1vw, 28px) clamp(20px, 2.6vw, 72px) 96px;
  max-width: clamp(1100px, 92vw, 2200px);
}

@media (max-width: 780px) {
  .app { --rail: 60px; }
  .rail { padding: 22px 8px; }
  .brand { justify-content: center; padding: 0 0 22px; }
  .brand span, .nav a span, .settings span, .who { display: none; }
  .nav a, .settings { justify-content: center; padding: 11px; }
  .rail-foot { padding: 14px 0 0; }
  .account { justify-content: center; }
  .main { padding: 12px 16px 60px; }
}

/* a tela que cabe na altura da janela (o livro do leitor): sem a folga de baixo */
.app.full-height .main { padding-bottom: 20px; }
@media (max-width: 780px) {
  .app.full-height .main { padding-bottom: 14px; }
}
</style>
