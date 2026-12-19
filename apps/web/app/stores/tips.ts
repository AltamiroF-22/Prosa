import { defineStore } from 'pinia'
import type { Tip } from '@prosa/shared'

/**
 * As dicas dos primeiros passos que o usuário logado já viu ou pulou
 * (VUL-51), como a API deu. Carrega uma vez e esquece quando o usuário muda.
 *
 * Enquanto não carregou (ou se a API falhou), toda dica conta como vista:
 * melhor não mostrar do que mostrar de novo a quem já pulou.
 */
export const useTipsStore = defineStore('tips', () => {
  const session = useSessionStore()
  const seen = ref<Set<Tip> | null>(null)
  let pending: Promise<void> | null = null

  /** Esquece o que veio (outra conta; nos testes, outro aparelho). */
  function reset() {
    seen.value = null
    pending = null
  }

  // outra conta no mesmo navegador: nada do anterior fica
  watch(() => session.user?.id, reset)

  function load() {
    if (seen.value || pending) return pending ?? Promise.resolve()
    pending = useTipsApi()
      .show()
      .then((view) => {
        seen.value = new Set(view.seen)
      })
      .catch(() => {})
      .finally(() => {
        pending = null
      })
    return pending
  }

  const ready = computed(() => seen.value !== null)

  function isSeen(tip: Tip) {
    return seen.value === null || seen.value.has(tip)
  }

  /** Dá por vistas na hora (não voltam nem se o servidor falhar agora). */
  async function dismiss(...tips: Tip[]) {
    if (!seen.value) return
    const fresh = tips.filter((tip) => !seen.value!.has(tip))
    if (fresh.length === 0) return
    seen.value = new Set([...seen.value, ...fresh])
    try {
      await useTipsApi().dismiss(fresh)
    } catch {
      // fica visto neste navegador; o servidor recebe de novo na próxima dica dispensada
    }
  }

  return { ready, load, isSeen, dismiss, reset }
})
