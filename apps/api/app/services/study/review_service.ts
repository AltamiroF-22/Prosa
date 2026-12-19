import { inject } from '@adonisjs/core'
import {
  getLanguageAdapter,
  type LanguageCode,
  type ReviewItem,
  type ReviewQueueView,
  type ReviewWord,
} from '@prosa/shared'
import Card from '#models/card'
import Deck from '#models/deck'
import Lexeme from '#models/lexeme'
import Note from '#models/note'
import Occurrence from '#models/occurrence'
import type ReviewCard from '#models/review_card'
import Sense from '#models/sense'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'
import { senseView } from '#services/reading/sense_view'
import TextAnalyzer from '#services/reading/text_analyzer'
import { preview } from '#services/review/review_engine'
import { toCardState } from '#services/study/card_state'
import { findTerm } from '#services/study/find_term'
import QueueService from '#services/study/queue_service'
import { reviewHints } from '#services/study/review_hints'

/** O que a tela precisa de uma nota além dos cards dela. */
interface NoteContext {
  note: Note
  card: Card
  sense: Sense | null
  deck: string | null
  reading: string | null
}

const MINUTE = 60_000

/**
 * A tela Revisão: a fila do dia (QueueService) com o que cada card da
 * frase precisa para aparecer — o enunciado e a referência (guardados ao
 * criar o card), a frase de origem, o sentido, a leitura, o baralho e
 * quando ele volta com cada resposta. Tudo parte de `ownedBy(user)`. A
 * revisão não chama a IA.
 */
@inject()
export default class ReviewService {
  constructor(
    private clock: Clock,
    private queue: QueueService
  ) {}

  async queueView(user: Owner, language: LanguageCode): Promise<ReviewQueueView> {
    const today = await this.queue.today(user, language)
    const contexts = await this.contexts(
      user,
      today.items.map((item) => item.card.noteId)
    )
    const now = this.clock.now()

    // as palavras da frase, só no primeiro contato (VUL-52)
    const words = new Map<number, ReviewWord[]>()
    for (const { card } of today.items) {
      if (card.kind !== 'apresentar') continue
      const context = contexts.get(card.noteId)!
      words.set(card.id, await this.sentenceWords(user, language, context))
    }

    return {
      language,
      newPerDay: today.newPerDay,
      newRemaining: today.newRemaining,
      items: today.items.map(({ reason, card }) => ({
        reason,
        ...this.item(card, contexts.get(card.noteId)!, now, words.get(card.id) ?? null),
      })),
    }
  }

  /**
   * As palavras da frase com a leitura de cada uma (o mesmo corte do leitor:
   * o adapter e o dicionário). A palavra do card fica com a leitura dela na
   * frase (a da marca ou a do sentido); as outras, com a principal do
   * dicionário. Sem a palavra no dicionário, no mandarim, cada caractere com
   * a leitura dele, quando o dicionário tem.
   */
  private async sentenceWords(
    user: Owner,
    language: LanguageCode,
    context: NoteContext
  ): Promise<ReviewWord[]> {
    const adapter = getLanguageAdapter(language)
    const sentence = context.note.sentence
    const all = await new TextAnalyzer().tokenize(user, adapter, sentence)
    const tokens = all.filter((token) => token.isWord)
    const key = (text: string) => adapter.normalize(text).toLowerCase()
    const terms = new Set(tokens.map((token) => key(token.text)))
    if (adapter.readingByCharacter) {
      for (const token of tokens) for (const char of token.text) terms.add(key(char))
    }
    const lexemes =
      terms.size > 0
        ? await Lexeme.visibleTo(user)
            .where('lexemes.language', language)
            .whereRaw('lower(lexemes.term) = any(?)', [[...terms]])
            .preload('readings', (readings) => readings.orderBy('is_primary', 'desc').orderBy('id'))
            // o dicionário compartilhado antes do lexema do usuário
            .orderByRaw('lexemes.owner_user_id is not null')
            .orderBy('lexemes.id')
        : []
    const readingOf = new Map<string, string>()
    for (const lexeme of lexemes) {
      const reading = lexeme.readings[0]?.reading
      if (reading && !readingOf.has(key(lexeme.term))) readingOf.set(key(lexeme.term), reading)
    }

    const at = findTerm(sentence, context.note.term)
    return tokens.map((token) => {
      if (at && token.start === at.start && token.end === at.end && context.reading) {
        return { start: token.start, end: token.end, reading: context.reading }
      }
      let reading = readingOf.get(key(token.text)) ?? null
      if (reading === null && adapter.readingByCharacter) {
        const chars = [...token.text].map((char) => readingOf.get(key(char)) ?? null)
        if (chars.every((char) => char !== null)) reading = chars.join(' ')
      }
      return { start: token.start, end: token.end, reading }
    })
  }

  private item(
    card: ReviewCard,
    context: NoteContext,
    now: Date,
    words: ReviewWord[] | null
  ): Omit<ReviewItem, 'reason'> {
    const { note, card: senseCard } = context
    const dates = preview(toCardState(card), now)
    const minutes = (date: Date) =>
      Math.max(1, Math.round((date.getTime() - now.getTime()) / MINUTE))
    const at = findTerm(note.sentence, note.term)

    return {
      card: {
        id: card.id,
        kind: card.kind,
        change: card.change,
        state: card.state,
        reps: card.reps,
        lapses: card.lapses,
        helpReveals: card.helpReveals,
      },
      senseCardId: senseCard.id,
      exercise: {
        instruction: card.instruction,
        prompt: card.prompt,
        reference: card.reference,
        hints: reviewHints(
          {
            kind: card.kind,
            reference: card.reference,
            grammarHint: card.grammarHint,
            termInReference: card.termInReference,
            noteTerm: note.term,
          },
          getLanguageAdapter(card.language)
        ),
      },
      lexeme: {
        id: senseCard.lexeme.id,
        term: senseCard.lexeme.term,
        kind: senseCard.lexeme.kind,
      },
      sense: context.sense ? senseView(context.sense, senseCard.language) : null,
      reading: context.reading,
      sentence: { text: note.sentence, start: at?.start ?? -1, end: at?.end ?? -1 },
      // só no primeiro contato a tradução é parte do card; nos outros, é ajuda pedida
      translation: card.kind === 'apresentar' ? note.translationPt : null,
      words,
      deck: context.deck,
      intervals: {
        limpo: minutes(dates.limpo),
        travei: minutes(dates.travei),
        nao_lembrei: minutes(dates.nao_lembrei),
      },
    }
  }

  /**
   * O contexto de cada nota: o card do sentido (com a palavra), o sentido,
   * a marca de onde a frase veio (a leitura escolhida e o baralho do texto).
   */
  private async contexts(user: Owner, noteIds: number[]) {
    const result = new Map<number, NoteContext>()
    const ids = [...new Set(noteIds)]
    if (ids.length === 0) return result

    const notes = await Note.ownedBy(user)
      .whereIn('notes.id', ids)
      .preload('card', (card) =>
        card.preload('lexeme', (lexeme) =>
          lexeme.preload('readings', (readings) =>
            readings.orderBy('is_primary', 'desc').orderBy('id')
          )
        )
      )

    const senseIds = notes
      .map((note) => note.card.senseId)
      .filter((id): id is number => id !== null)
    const senses =
      senseIds.length > 0 ? await Sense.visibleTo(user).whereIn('senses.id', senseIds) : []
    const senseById = new Map(senses.map((sense) => [sense.id, sense]))

    const occurrenceIds = notes
      .map((note) => note.occurrenceId)
      .filter((id): id is number => id !== null)
    const occurrences =
      occurrenceIds.length > 0
        ? await Occurrence.ownedBy(user).whereIn('occurrences.id', occurrenceIds)
        : []
    const occurrenceById = new Map(occurrences.map((occurrence) => [occurrence.id, occurrence]))

    const textIds = [...new Set(occurrences.map((occurrence) => occurrence.textId))]
    const decks =
      textIds.length > 0 ? await Deck.ownedBy(user).whereIn('decks.text_id', textIds) : []
    const deckByText = new Map(decks.map((deck) => [deck.textId, deck.name]))

    for (const note of notes) {
      const card = note.card
      const occurrence = note.occurrenceId ? occurrenceById.get(note.occurrenceId) : undefined
      const sense = card.senseId ? (senseById.get(card.senseId) ?? null) : null
      result.set(note.id, {
        note,
        card,
        sense,
        deck: occurrence ? (deckByText.get(occurrence.textId) ?? null) : null,
        reading:
          occurrence?.reading ?? sense?.reading ?? card.lexeme.readings?.[0]?.reading ?? null,
      })
    }
    return result
  }
}
