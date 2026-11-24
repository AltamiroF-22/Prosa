import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import LoginPage from '~/pages/login.vue'

// Teste de fumaça: a tela de login monta e mostra o formulário.
describe('tela de login', () => {
  it('renderiza o formulário de entrada', async () => {
    const page = await mountSuspended(LoginPage, { route: false })

    expect(page.find('h1').text()).toBe('Entrar')
    expect(page.find('input[type="email"]').exists()).toBe(true)
    expect(page.find('input[type="password"]').exists()).toBe(true)
    expect(page.find('button[type="submit"]').text()).toContain('Entrar')
    expect(page.find('a[href="/cadastro"]').text()).toContain('Criar conta')
  })
})
