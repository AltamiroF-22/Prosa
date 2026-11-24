<script setup lang="ts">
definePageMeta({ layout: 'auth', public: true })
useHead({ title: 'Criar conta — Prosa' })

const session = useSessionStore()

const form = reactive({ inviteCode: '', fullName: '', email: '', password: '' })
const loading = ref(false)
const error = ref('')

async function submit() {
  error.value = ''
  loading.value = true
  try {
    await session.signup({ ...form })
    await navigateTo('/')
  } catch (cause) {
    error.value = apiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div>
    <span class="lbl">Convite</span>
    <h1 class="mt-2">
      Criar conta
    </h1>
    <p class="mt-2 text-fumaca">
      O Prosa é só para convidados. Use o código que você recebeu.
    </p>

    <form class="mt-7 flex flex-col gap-4" @submit.prevent="submit">
      <UFormField label="Código de convite" name="inviteCode">
        <UInput
          v-model="form.inviteCode"
          placeholder="XXXX-XXXX-XXXX"
          autocomplete="off"
          autocapitalize="characters"
          required
          size="lg"
          class="w-full font-mono"
        />
      </UFormField>

      <UFormField label="Nome" name="fullName" hint="Opcional">
        <UInput v-model="form.fullName" autocomplete="name" size="lg" class="w-full" />
      </UFormField>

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

      <UFormField label="Senha" name="password" help="Pelo menos 8 caracteres.">
        <UInput
          v-model="form.password"
          type="password"
          autocomplete="new-password"
          minlength="8"
          required
          size="lg"
          class="w-full"
        />
      </UFormField>

      <p v-if="error" role="alert" class="text-sm text-error">
        {{ error }}
      </p>

      <UButton type="submit" size="lg" block :loading="loading">
        Criar conta
      </UButton>
    </form>

    <p class="mt-6 text-fumaca">
      Já tem conta?
      <NuxtLink to="/login" class="text-tinta underline underline-offset-4">
        Entrar
      </NuxtLink>
    </p>
  </div>
</template>
