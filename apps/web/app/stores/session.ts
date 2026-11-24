import { defineStore } from 'pinia'
import type { AuthSession, AuthUser } from '@prosa/shared'

const TOKEN_KEY = 'prosa.token'

export interface LoginForm {
  email: string
  password: string
}

export interface SignupForm extends LoginForm {
  fullName: string
  inviteCode: string
}

export const useSessionStore = defineStore('session', () => {
  const token = ref<string | null>(null)
  const user = ref<AuthUser | null>(null)
  /** Vira true depois da primeira tentativa de recuperar a sessão guardada. */
  const ready = ref(false)

  const isLoggedIn = computed(() => user.value !== null)
  const isAdmin = computed(() => user.value?.role === 'admin')

  function start(session: AuthSession) {
    token.value = session.token
    user.value = session.user
    writeStored(TOKEN_KEY, session.token)
  }

  function clear() {
    token.value = null
    user.value = null
    writeStored(TOKEN_KEY, null)
  }

  /**
   * Chamada pelo middleware de rota antes da primeira tela: se há um token
   * guardado, pergunta à API quem é o dono dele.
   */
  async function restore() {
    if (ready.value) {
      return
    }

    token.value = readStored(TOKEN_KEY)
    if (token.value) {
      try {
        const response = await useApi()<{ data: AuthUser }>('/auth/me')
        user.value = response.data
      } catch {
        // token recusado (o useApi já limpou a sessão) ou API fora do ar:
        // em ambos os casos o usuário cai na tela de login
        user.value = null
      }
    }

    ready.value = true
  }

  async function login(form: LoginForm) {
    const response = await useApi()<{ data: AuthSession }>('/auth/login', {
      method: 'POST',
      body: form,
    })
    start(response.data)
  }

  async function signup(form: SignupForm) {
    const response = await useApi()<{ data: AuthSession }>('/auth/signup', {
      method: 'POST',
      body: { ...form, fullName: form.fullName.trim() || null },
    })
    start(response.data)
  }

  async function logout() {
    try {
      await useApi()('/auth/logout', { method: 'POST' })
    } catch {
      // mesmo sem resposta da API, a sessão local é encerrada
    } finally {
      clear()
    }
  }

  return { token, user, ready, isLoggedIn, isAdmin, restore, login, signup, logout, clear }
})
