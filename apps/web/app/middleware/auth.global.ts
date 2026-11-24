/**
 * Toda rota é protegida, menos as que declaram `public: true` (login e
 * cadastro). Quem já está logado não volta para as telas públicas.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  const session = useSessionStore()
  await session.restore()

  const isPublic = to.meta.public === true

  if (!session.isLoggedIn && !isPublic) {
    return navigateTo('/login')
  }

  if (session.isLoggedIn && isPublic) {
    return navigateTo('/')
  }
})
