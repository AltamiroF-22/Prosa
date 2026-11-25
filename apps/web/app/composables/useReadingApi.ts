import type {
  HelpKind,
  LanguageCode,
  MarkView,
  RevealResult,
  SourceKind,
  SourceSummary,
  TextView,
} from '@prosa/shared'

export interface NewSource {
  language: LanguageCode
  title: string
  kind: SourceKind
  url?: string | null
  author?: string | null
  body: string
}

/** Item da fila do dia (GET /queue), só o que o front usa por enquanto. */
export interface QueueItemView {
  reason: 'due' | 'new' | 'later'
  card: { id: number; lexeme: { term: string } }
}

/**
 * Chamadas da API de fontes, leitor e fila. As telas falam com a API só
 * por aqui (e os testes de tela trocam este composable por um falso).
 */
export function useReadingApi() {
  const api = useApi()

  return {
    async listSources(language: LanguageCode) {
      const response = await api<{ data: SourceSummary[] }>('/sources', { query: { language } })
      return response.data
    },

    async createSource(source: NewSource) {
      const response = await api<{ data: SourceSummary }>('/sources', {
        method: 'POST',
        body: source,
      })
      return response.data
    },

    async getText(textId: number) {
      const response = await api<{ data: TextView }>(`/texts/${textId}`)
      return response.data
    },

    async mark(textId: number, charStart: number, charEnd: number) {
      const response = await api<{ data: MarkView }>(`/texts/${textId}/marks`, {
        method: 'POST',
        body: { charStart, charEnd },
      })
      return response.data
    },

    async reveal(cardId: number, what: HelpKind) {
      const response = await api<{ data: RevealResult }>(`/cards/${cardId}/reveal`, {
        method: 'POST',
        body: { what },
      })
      return response.data
    },

    async saveProgress(textId: number, progress: number) {
      await api(`/texts/${textId}/progress`, { method: 'PATCH', body: { progress } })
    },

    async queue(language: LanguageCode) {
      const response = await api<{ data: { items: QueueItemView[] } }>('/queue', {
        query: { language },
      })
      return response.data.items
    },
  }
}
