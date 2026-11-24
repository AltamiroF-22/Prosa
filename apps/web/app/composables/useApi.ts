/**
 * Cliente da API: põe o endereço base e o token da sessão em toda chamada.
 * Se a API responder 401 a um token que tínhamos, a sessão local é descartada.
 */
export function useApi() {
  const config = useRuntimeConfig()
  const session = useSessionStore()

  return $fetch.create({
    baseURL: config.public.apiBase,
    onRequest({ options }) {
      if (session.token) {
        options.headers.set('Authorization', `Bearer ${session.token}`)
      }
    },
    onResponseError({ response }) {
      if (response.status === 401) {
        session.clear()
      }
    },
  })
}
