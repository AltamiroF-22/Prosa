import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import { errors } from '@vinejs/vine'
import type { ReviewTranslationView } from '@prosa/shared'
import TranslationUnavailableException from '#exceptions/translation_unavailable_exception'
import Card from '#models/card'
import ReviewCard from '#models/review_card'
import type { Owner } from '#models/mixins/owned_by_user'
import ReaderTranslationService from '#services/ai/reader_translation_service'

/** O que uma tradução deu: o texto, ou por que não veio. */
type Attempt = { text: string | null; failure: TranslationUnavailableException | null }

/**
 * O "Pedir tradução" da revisão: a palavra (ou o trecho) no sentido da frase
 * e a frase inteira em português.
 *
 * - a palavra sai da tradução do leitor (`ReaderTranslationService.word`,
 *   com a marca de onde a frase veio): mesma IA, mesmo cache, mesmo gasto;
 * - a frase é a tradução que a nota ganhou ao nascer (`notes.translation_pt`,
 *   sem IA). Sem ela, a tradução da frase do leitor. No traduzir ela não
 *   vem: lá a frase em português já é o enunciado;
 * - conta como ajuda no card do sentido, como o reveal.
 *
 * Sem IA, volta o que der; sem nada, o motivo (TranslationUnavailable).
 * O card de outro usuário não é achado (404).
 */
@inject()
export default class ReviewTranslationService {
  constructor(private translations: ReaderTranslationService) {}

  async translate(user: Owner, reviewCardId: number): Promise<ReviewTranslationView> {
    const card = await ReviewCard.ownedBy(user)
      .where('review_cards.id', reviewCardId)
      .preload('note', (note) => note.preload('occurrence'))
      .firstOrFail()
    const note = card.note
    const occurrence = note.occurrence ?? null

    const term = occurrence
      ? await this.attempt(async () => {
          const view = await this.translations.word(
            user,
            occurrence.textId,
            occurrence.charStart,
            occurrence.charEnd
          )
          return view.translation
        })
      : { text: null, failure: null }

    let sentence: Attempt = { text: null, failure: null }
    if (card.kind !== 'traduzir') {
      sentence = note.translationPt
        ? { text: note.translationPt, failure: null }
        : occurrence
          ? await this.attempt(async () => {
              const view = await this.translations.sentence(
                user,
                occurrence.textId,
                occurrence.charStart,
                occurrence.charEnd
              )
              return view.translation
            })
          : sentence
    }

    const failure = term.failure ?? sentence.failure
    if (term.text === null && sentence.text === null && failure) throw failure

    const senseCard = await Card.ownedBy(user).where('cards.id', note.cardId).firstOrFail()
    await db.from('cards').where('id', senseCard.id).increment('help_reveals', 1)

    return {
      term: { text: note.term, translation: term.text },
      sentence: sentence.text,
      helpReveals: senseCard.helpReveals + 1,
    }
  }

  /** Uma tradução que pode não vir (sem IA, ou trecho que não serve). */
  private async attempt(run: () => Promise<string>): Promise<Attempt> {
    try {
      return { text: await run(), failure: null }
    } catch (error) {
      if (error instanceof TranslationUnavailableException) return { text: null, failure: error }
      if (error instanceof errors.E_VALIDATION_ERROR) return { text: null, failure: null }
      throw error
    }
  }
}
