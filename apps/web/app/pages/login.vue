<script setup lang="ts">
definePageMeta({ layout: 'auth', public: true })
useHead({ title: 'Entrar — Prosa' })

const session = useSessionStore()

const form = reactive({ email: '', password: '' })
const loading = ref(false)
const error = ref('')

async function submit() {
  error.value = ''
  loading.value = true
  try {
    await session.login({ email: form.email, password: form.password })
    await navigateTo('/')
  } catch (cause) {
    error.value = apiErrorMessage(cause, { 400: 'E-mail ou senha incorretos.' })
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div>
    <span class="lbl">Acesso</span>
    <h1 class="mt-2">
      Entrar
    </h1>
    <p class="mt-2 text-fumaca">
      Continue de onde você parou.
    </p>

    <form class="mt-7 flex flex-col gap-4" @submit.prevent="submit">
      <UFormField label="E-mail" name="email">
        <UInput
          v-model="form.email"
          type="email"
          autocomplete="email"
          required
          size="lg"
          class="w-full"
        />
      </UFormField>

      <UFormField label="Senha" name="password">
        <UInput
          v-model="form.password"
          type="password"
          autocomplete="current-password"
          required
          size="lg"
          class="w-full"
        />
      </UFormField>

      <p v-if="error" role="alert" class="text-sm text-error">
        {{ error }}
      </p>

      <UButton type="submit" size="lg" block :loading="loading">
        Entrar
      </UButton>
    </form>

    <p class="mt-6 text-fumaca">
      Recebeu um convite?
      <NuxtLink to="/cadastro" class="text-tinta underline underline-offset-4">
        Criar conta
      </NuxtLink>
    </p>
  </div>
</template>
