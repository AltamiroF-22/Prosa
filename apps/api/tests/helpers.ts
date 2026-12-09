import User from '#models/user'
import Invite from '#models/invite'
import Lexeme from '#models/lexeme'
import Card from '#models/card'
import Note from '#models/note'
import ReviewCard from '#models/review_card'
import { newCardState } from '#services/review/review_engine'
import { applyCardState } from '#services/study/card_state'
import { DateTime } from 'luxon'
import type { LanguageCode, UserRole } from '@prosa/shared'

export const PASSWORD = 'senha-de-teste-123'

export async function createUser(email: string, role: UserRole = 'member') {
  return User.create({ fullName: null, email, password: PASSWORD, role })
}

export async function createAdmin(email = 'admin@prosa.test') {
  return createUser(email, 'admin')
}

/**
 * Convite ainda não usado, criado por um admin.
 */
export async function createInvite(admin?: User) {
  const createdBy = admin ?? (await createAdmin())
  return Invite.create({ code: Invite.generateCode(), createdBy: createdBy.id })
}

/**
 * `count` palavras de teste no dicionário: termo-1, termo-2…
 */
export async function createLexemes(
  language: LanguageCode,
  count: number,
  prefix: string = language
) {
  const lexemes: Lexeme[] = []
  for (let i = 1; i <= count; i++) {
    lexemes.push(
      await Lexeme.create({
        language,
        term: `${prefix}-${i}`,
        sense: '',
        kind: 'word',
        level: null,
        frequencyRank: i,
      })
    )
  }
  return lexemes
}

/** Os cards de uma nota de teste, na ordem: traduzir, negativa, pergunta, passado… */
const TEST_CARDS = [
  { kind: 'traduzir', change: null },
  { kind: 'mudanca', change: 'negativa' },
  { kind: 'mudanca', change: 'pergunta' },
  { kind: 'mudanca', change: 'passado' },
] as const

/**
 * `count` notas prontas (frase + card do sentido), cada uma com `cardsPerNote`
 * cards da frase novos, gravadas direto no banco, sem IA. A nota i nasce
 * i segundos depois de `at`, para a ordem das novas ser previsível.
 */
export async function createNotes(
  user: { id: number },
  language: LanguageCode,
  count: number,
  {
    prefix = language as string,
    cardsPerNote = 1,
    at = new Date('2026-03-10T12:00:00Z'),
  }: { prefix?: string; cardsPerNote?: number; at?: Date } = {}
) {
  const lexemes = await createLexemes(language, count, prefix)
  const notes: { card: Card; note: Note; reviewCards: ReviewCard[] }[] = []
  for (const [i, lexeme] of lexemes.entries()) {
    const createdAt = DateTime.fromJSDate(new Date(at.getTime() + i * 1000))
    const card = await Card.create({
      userId: user.id,
      lexemeId: lexeme.id,
      senseId: null,
      language,
      example: null,
      helpReveals: 0,
      createdAt,
    })
    const note = await Note.create({
      userId: user.id,
      language,
      cardId: card.id,
      occurrenceId: null,
      sentence: `We like ${lexeme.term} a lot.`,
      term: lexeme.term,
      translationPt: `Nós gostamos muito de ${lexeme.term}.`,
      status: 'pronta',
      generationAttempts: 1,
      startedAt: null,
      archivedAt: null,
      createdAt,
    })
    const reviewCards: ReviewCard[] = []
    for (const [position, { kind, change }] of TEST_CARDS.slice(0, cardsPerNote).entries()) {
      const reviewCard = new ReviewCard()
      reviewCard.merge({
        userId: user.id,
        language,
        noteId: note.id,
        kind,
        change,
        position,
        instruction: 'Faça',
        prompt: note.sentence,
        reference: note.sentence,
        helpReveals: 0,
        createdAt,
      })
      applyCardState(reviewCard, newCardState(at))
      await reviewCard.save()
      reviewCards.push(reviewCard)
    }
    notes.push({ card, note, reviewCards })
  }
  return notes
}

/**
 * Uma frase do card do sentido com a tradução firme (o card de traduzir em
 * revisão, estabilidade de 10 dias): o "alvo" do leitor e a cobertura.
 */
export async function addFirmTranslation(card: Card, sentence = 'Firm sentence.') {
  const [{ reviewCards }] = await createNotesFor(card, [sentence])
  const translate = reviewCards[0]
  translate.state = 2
  translate.scheduleStatus = 'review'
  translate.reps = 3
  translate.stability = 10
  await translate.save()
  return translate
}

/** Notas prontas de um card do sentido que já existe, cada uma com o card de traduzir. */
export async function createNotesFor(card: Card, sentences: string[]) {
  const result: { note: Note; reviewCards: ReviewCard[] }[] = []
  for (const sentence of sentences) {
    const now = DateTime.now()
    const note = await Note.create({
      userId: card.userId,
      language: card.language,
      cardId: card.id,
      occurrenceId: null,
      sentence,
      term: sentence,
      translationPt: null,
      status: 'pronta',
      generationAttempts: 1,
      startedAt: null,
      archivedAt: null,
      createdAt: now,
    })
    const reviewCard = new ReviewCard()
    reviewCard.merge({
      userId: card.userId,
      language: card.language,
      noteId: note.id,
      kind: 'traduzir',
      change: null,
      position: 0,
      instruction: 'Traduza',
      prompt: sentence,
      reference: sentence,
      helpReveals: 0,
      createdAt: now,
    })
    applyCardState(reviewCard, newCardState(now.toJSDate()))
    await reviewCard.save()
    result.push({ note, reviewCards: [reviewCard] })
  }
  return result
}
