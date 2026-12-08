import type {
  DeckView,
  DefinitionView,
  HelpKind,
  LanguageCode,
  MarkView,
  RevealResult,
  ReviewAnswer,
  ReviewExercises,
  ReviewQueueView,
  SenseChoice,
  SentenceTranslationView,
  WordTranslationView,
  SourceKind,
  SourceSummary,
  TextView,
  UnmarkResult,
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

/** POST /cards/:id/answer */
export interface AnswerBody {
  answer: ReviewAnswer
  typed?: string | null
  helpUsed?: boolean
  elapsedMs?: number | null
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

    /** Marca para estudar ou, com `known`, como "já sei" (neste sentido). */
    async mark(textId: number, charStart: number, charEnd: number, { known = false } = {}) {
      const response = await api<{ data: MarkView }>(`/texts/${textId}/marks`, {
        method: 'POST',
        body: { charStart, charEnd, known },
      })
      return response.data
    },

    /** "Já sei" (true) ou "voltar a estudar" (false) numa marca: vale para o sentido dela. */
    async setKnown(occurrenceId: number, known: boolean) {
      const response = await api<{ data: MarkView }>(`/occurrences/${occurrenceId}/known`, {
        method: 'PUT',
        body: { known },
      })
      return response.data
    },

    /** "Voltar a estudar" um sentido sabido, pelo card (tela Baralhos). */
    async forgetCard(cardId: number) {
      await api(`/cards/${cardId}/known`, { method: 'DELETE' })
    },

    /** Com a marca, a leitura é a escolhida naquele texto e vem a explicação em contexto. */
    async reveal(cardId: number, what: HelpKind, occurrenceId?: number) {
      const response = await api<{ data: RevealResult }>(`/cards/${cardId}/reveal`, {
        method: 'POST',
        body: { what, occurrenceId },
      })
      return response.data
    },

    /** O painel de uma marca (também para saber se a análise do sentido terminou). */
    async getMark(occurrenceId: number) {
      const response = await api<{ data: MarkView }>(`/occurrences/${occurrenceId}`)
      return response.data
    },

    /** Desmarcar (e o "Desfazer" logo depois de marcar). */
    async unmark(occurrenceId: number) {
      const response = await api<{ data: UnmarkResult }>(`/occurrences/${occurrenceId}`, {
        method: 'DELETE',
      })
      return response.data
    },

    /** Os sentidos possíveis da palavra marcada ("não é esse"). */
    async senses(occurrenceId: number) {
      const response = await api<{ data: SenseChoice[] }>(`/occurrences/${occurrenceId}/senses`)
      return response.data
    },

    async chooseSense(occurrenceId: number, senseId: number) {
      const response = await api<{ data: MarkView }>(`/occurrences/${occurrenceId}/sense`, {
        method: 'PUT',
        body: { senseId },
      })
      return response.data
    },

    async acceptSuggestion(occurrenceId: number) {
      const response = await api<{ data: MarkView }>(`/occurrences/${occurrenceId}/suggestion`, {
        method: 'POST',
      })
      return response.data
    },

    async decks(language: LanguageCode) {
      const response = await api<{ data: DeckView[] }>('/decks', { query: { language } })
      return response.data
    },

    async archiveCard(cardId: number) {
      await api(`/cards/${cardId}/archive`, { method: 'POST' })
    },

    /**
     * As definições da palavra (ou do trecho) no próprio idioma, com a
     * classe gramatical. Só consulta: não cria nada e não chama a IA.
     */
    async definition(textId: number, charStart: number, charEnd: number) {
      const response = await api<{ data: DefinitionView }>(`/texts/${textId}/definition`, {
        query: { charStart, charEnd },
      })
      return response.data
    },

    /**
     * A palavra (ou o trecho) traduzida para o português no sentido da
     * frase (pode chamar a IA no servidor). Sem IA: 429/503 com
     * TranslationUnavailable.
     */
    async translateWord(textId: number, charStart: number, charEnd: number) {
      const response = await api<{ data: WordTranslationView }>(`/texts/${textId}/word-translation`, {
        method: 'POST',
        body: { charStart, charEnd },
      })
      return response.data
    },

    /**
     * A frase em que o trecho aparece, traduzida para o português (pode
     * chamar a IA no servidor). Sem IA: 429/503 com TranslationUnavailable.
     */
    async translateSentence(textId: number, charStart: number, charEnd: number) {
      const response = await api<{ data: SentenceTranslationView }>(`/texts/${textId}/translation`, {
        method: 'POST',
        body: { charStart, charEnd },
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

    /** A fila do dia pronta para a tela Revisão. */
    async review(language: LanguageCode) {
      const response = await api<{ data: ReviewQueueView }>('/review', { query: { language } })
      return response.data
    },

    /** O exercício de cada card (pode chamar a IA no servidor). */
    async exercises(cardIds: number[]) {
      const response = await api<{ data: ReviewExercises }>('/review/exercises', {
        method: 'POST',
        body: { cardIds },
      })
      return response.data.exercises
    },

    async answer(cardId: number, body: AnswerBody) {
      await api(`/cards/${cardId}/answer`, { method: 'POST', body })
    },
  }
}
