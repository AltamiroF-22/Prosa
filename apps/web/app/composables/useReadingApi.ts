import type {
  DeckView,
  DefinitionView,
  HelpKind,
  LanguageCode,
  MarkView,
  RevealResult,
  ReviewAnswer,
  ReviewCorrectionView,
  ReviewQueueView,
  ReviewTranslationView,
  SenseChoice,
  SentenceTranslationView,
  SentenceTranslationsView,
  WordTranslationView,
  SourceKind,
  SourceSummary,
  TextDifficulty,
  TextView,
  UnmarkResult,
  WriteTextRequest,
} from '@prosa/shared'

export interface NewSource {
  language: LanguageCode
  title: string
  kind: SourceKind
  url?: string | null
  author?: string | null
  body: string
}

/** POST /review/cards/:id/answer (um card da frase) */
export interface AnswerBody {
  answer: ReviewAnswer
  typed?: string | null
  helpUsed?: boolean
  /** Até que dica a pessoa foi (0 a 3); toda dica conta como ajuda. */
  hintsUsed?: number
  elapsedMs?: number | null
  /** A resposta que a correção sugeriu (só registro, para comparar com a escolhida). */
  suggestedAnswer?: ReviewAnswer | null
  /** A resposta foi falada: `typed` é o que o app entendeu (só registro). */
  spoken?: boolean
}

/** POST /review/cards/:id/copy (o primeiro contato com a frase, VUL-52) */
export interface CopyBody {
  typed: string
  /** Repetiu em voz alta: `typed` é o que o app entendeu. */
  spoken?: boolean
  /** Pediu a leitura (pinyin ou IPA) da frase: conta como ajuda. */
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

    /** A IA escreve um texto no nível da pessoa, que vira uma fonte (VUL-50). */
    async writeText(request: WriteTextRequest) {
      const response = await api<{ data: SourceSummary }>('/sources/write', {
        method: 'POST',
        body: request,
      })
      return response.data
    },

    /** A dificuldade do texto colado, antes de salvar (VUL-49): só um aviso. */
    async sourceDifficulty(language: LanguageCode, body: string) {
      const response = await api<{ data: TextDifficulty }>('/sources/difficulty', {
        method: 'POST',
        body: { language, body },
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
     * classe gramatical. Só consulta: não cria nada e não conta como ajuda.
     * Com `glance` (o toque na palavra, VUL-47), vem também a leitura e o
     * significado em português do sentido mais comum (o servidor pode
     * gerar o português uma vez, para todos).
     */
    async definition(
      textId: number,
      charStart: number,
      charEnd: number,
      { glance = false }: { glance?: boolean } = {}
    ) {
      const response = await api<{ data: DefinitionView }>(`/texts/${textId}/definition`, {
        query: glance ? { charStart, charEnd, glance: true } : { charStart, charEnd },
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

    /**
     * O modo "com apoio" (VUL-48): as frases do texto, com o que já está
     * traduzido. Não chama a IA.
     */
    async sentenceTranslations(textId: number) {
      const response = await api<{ data: SentenceTranslationsView }>(
        `/texts/${textId}/sentence-translations`
      )
      return response.data
    },

    /**
     * Traduz as frases que faltam no trecho (a página aberta e a seguinte),
     * numa chamada só à IA no servidor. Sem IA: 429/503 com
     * TranslationUnavailable.
     */
    async translateSentences(textId: number, charStart: number, charEnd: number) {
      const response = await api<{ data: SentenceTranslationsView }>(
        `/texts/${textId}/sentence-translations`,
        { method: 'POST', body: { charStart, charEnd } }
      )
      return response.data
    },

    async saveProgress(textId: number, progress: number) {
      await api(`/texts/${textId}/progress`, { method: 'PATCH', body: { progress } })
    },

    /**
     * O sinal de dúvida (VUL-46): a pessoa pediu a leitura de caracteres que
     * o leitor escondia. Ela volta a aparecer por alguns dias. Não conta como
     * ajuda.
     */
    async doubtReadings(language: LanguageCode, characters: { character: string; reading: string }[]) {
      await api('/reading-doubts', { method: 'POST', body: { language, characters } })
    },

    /** A fila do dia pronta para a tela Revisão. */
    async review(language: LanguageCode) {
      const response = await api<{ data: ReviewQueueView }>('/review', { query: { language } })
      return response.data
    },

    /** Responde um card da frase: o FSRS dele decide quando ele volta. */
    async answer(reviewCardId: number, body: AnswerBody) {
      await api(`/review/cards/${reviewCardId}/answer`, { method: 'POST', body })
    },

    /**
     * O primeiro contato com a frase (VUL-52): a pessoa copiou (ou repetiu
     * em voz alta). Sem IA e sem FSRS; o próximo card da frase vem amanhã.
     */
    async copy(reviewCardId: number, body: CopyBody) {
      await api(`/review/cards/${reviewCardId}/copy`, { method: 'POST', body })
    },

    /**
     * Corrige o que se escreveu num card da frase: igual à referência, volta
     * sem IA; o resto, pela IA. Sem IA: 429/503 com TranslationUnavailable.
     */
    async correct(reviewCardId: number, typed: string) {
      const response = await api<{ data: ReviewCorrectionView }>(
        `/review/cards/${reviewCardId}/correction`,
        { method: 'POST', body: { typed } }
      )
      return response.data
    },

    /**
     * O "Pedir tradução" de um card da frase: a palavra no sentido da frase e
     * a frase em português. Conta como ajuda. Sem IA: 429/503.
     */
    async reviewTranslation(reviewCardId: number) {
      const response = await api<{ data: ReviewTranslationView }>(
        `/review/cards/${reviewCardId}/translation`,
        { method: 'POST' }
      )
      return response.data
    },
  }
}
