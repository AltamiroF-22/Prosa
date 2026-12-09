import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'
import type { UnmarkResult } from '@prosa/shared'
import Card from '#models/card'
import type Lexeme from '#models/lexeme'
import Occurrence from '#models/occurrence'
import Sense from '#models/sense'
import Text from '#models/text'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService from '#services/ai/ai_key_service'
import AnalysisQueue from '#services/ai/analysis_queue'
import CardQueue from '#services/ai/card_queue'
import Clock from '#services/clock'
import CardService from '#services/study/card_service'
import NoteService from '#services/study/note_service'

/** O que a análise da IA guarda na ocorrência, além do sentido. */
export interface AnalysisFields {
  reading: string | null
  dictionaryForm: string | null
  explanationPt: string | null
  explanationEn: string | null
  register: string | null
  suggestedStart: number | null
  suggestedEnd: number | null
}

const invalid = (field: string, rule: string, message: string) =>
  new errors.E_VALIDATION_ERROR([{ field, rule, message }])

/**
 * As ocorrências e o sentido delas. A regra do card:
 *
 * - um card por (usuário, sentido): o mesmo sentido em outro texto é uma
 *   nova ocorrência no mesmo card, e outro sentido é outro card;
 * - enquanto o sentido não é conhecido, a ocorrência fica no card "a
 *   definir" da palavra (um por palavra);
 * - quando a ocorrência ganha o sentido, a frase dela vira uma nota do card
 *   do sentido (NoteService), e a IA escreve os cards da frase pela fila;
 * - card que fica sem ocorrência: sem revisão é apagado; com revisão é
 *   arquivado (sai da fila, mantém o histórico). O mesmo vale para a nota
 *   que fica sem marca.
 *
 * A escolha do usuário sempre vence: a IA nunca troca um sentido que ele
 * escolheu.
 */
@inject()
export default class OccurrenceService {
  constructor(
    private clock: Clock,
    private cards: CardService,
    private notes: NoteService,
    private aiKeys: AiKeyService,
    private queue: AnalysisQueue,
    private cardQueue: CardQueue
  ) {}

  /**
   * Marca um lugar do texto. Instantâneo e sem IA: a ocorrência nasce
   * `analisando` (e vai para a fila) quando há IA, ou `sem_analise` quando
   * não há. Marcar o mesmo lugar de novo devolve a mesma ocorrência.
   */
  async create(
    user: Owner,
    text: Text,
    lexeme: Lexeme,
    range: { start: number; end: number; sentence: string },
    { known = false } = {}
  ): Promise<{ created: boolean; occurrence: Occurrence }> {
    const existing = await Occurrence.ownedBy(user)
      .where({ text_id: text.id, char_start: range.start, char_end: range.end })
      .first()
    if (existing) {
      // "já sei" num lugar já marcado: a marca passa a dizer "já sei"
      const occurrence =
        known && !existing.known ? await this.setKnown(user, existing.id, true) : existing
      return { created: false, occurrence }
    }

    const analyze = await this.aiKeys.available(user)
    const occurrence = await db.transaction(async (trx) => {
      const card =
        (await this.cards.undefinedCard(user, lexeme.id, trx)) ??
        (await this.cards.build(
          user,
          {
            lexemeId: lexeme.id,
            language: lexeme.language,
            senseId: null,
            example: range.sentence,
          },
          trx
        ))

      const created = await Occurrence.create(
        {
          userId: user.id,
          cardId: card.id,
          textId: text.id,
          language: text.language,
          sentence: range.sentence,
          charStart: range.start,
          charEnd: range.end,
          status: analyze ? 'analisando' : 'sem_analise',
          known,
          createdAt: DateTime.fromJSDate(this.clock.now()),
        },
        { client: trx }
      )
      await this.syncKnown(card, trx)
      return created
    })

    if (analyze) this.queue.schedule(user, text.id)
    return { created: true, occurrence }
  }

  find(user: Owner, occurrenceId: number, trx?: TransactionClientContract) {
    return Occurrence.ownedBy(user, { client: trx })
      .where('occurrences.id', occurrenceId)
      .firstOrFail()
  }

  /** Desmarcar: apaga a ocorrência e cuida do card que ficou sem ela. */
  async unmark(user: Owner, occurrenceId: number): Promise<UnmarkResult> {
    return db.transaction(async (trx) => {
      const occurrence = await this.find(user, occurrenceId, trx)
      const card = await this.lockCard(user, occurrence.cardId, trx)
      await occurrence.delete()
      await this.notes.release(user, card.id, occurrence.sentence, trx)
      return { occurrenceId, card: await this.cleanup(card, trx) }
    })
  }

  /** O usuário escolhe o sentido: vence sempre, inclusive o da IA. */
  async chooseSense(user: Owner, occurrenceId: number, senseId: number) {
    const occurrence = await this.find(user, occurrenceId)
    const card = await Card.ownedBy(user).where('cards.id', occurrence.cardId).firstOrFail()
    const sense = await Sense.visibleTo(user)
      .where('senses.id', senseId)
      .where('senses.lexeme_id', card.lexemeId)
      .first()
    if (!sense) throw invalid('senseId', 'exists', 'Esse sentido não é desta palavra')

    return this.assign(user, occurrenceId, sense, 'usuario')
  }

  /**
   * Põe a ocorrência no card do sentido. Se o card atual é "a definir" e
   * só tem esta ocorrência, ele mesmo vira o card do sentido (o histórico
   * fica com ele); senão a ocorrência muda para o card do sentido, que é
   * criado se preciso (ou desarquivado).
   *
   * A frase da ocorrência vira uma nota do card do sentido (ou volta para a
   * que já existe); a nota do card de antes sai, se ficou sem marca. A nota
   * nova espera a IA escrever os cards dela, pela fila.
   */
  async assign(
    user: Owner,
    occurrenceId: number,
    sense: Sense,
    chosenBy: 'ia' | 'usuario',
    analysis?: AnalysisFields
  ): Promise<Occurrence> {
    const result = await db.transaction(async (trx) => {
      const occurrence = await Occurrence.ownedBy(user, { client: trx })
        .where('occurrences.id', occurrenceId)
        .forUpdate()
        .firstOrFail()
      // a escolha do usuário vence: a IA só completa o que falta
      if (chosenBy === 'ia' && occurrence.senseChosenBy === 'usuario') {
        return { occurrence, generating: false }
      }

      const current = await this.lockCard(user, occurrence.cardId, trx)
      let target = await Card.ownedBy(user, { client: trx })
        .where('sense_id', sense.id)
        .forUpdate()
        .first()

      if (!target) {
        const others = await Occurrence.ownedBy(user, { client: trx })
          .where('card_id', current.id)
          .whereNot('occurrences.id', occurrence.id)
          .first()
        if (current.senseId === null && !others) {
          current.senseId = sense.id
          target = current
        } else {
          target = await this.cards.build(
            user,
            {
              lexemeId: sense.lexemeId,
              language: occurrence.language,
              senseId: sense.id,
              example: occurrence.sentence,
            },
            trx
          )
        }
      }
      if (target.archivedAt) target.archivedAt = null
      await target.save()

      // O usuário trocou o sentido que a IA tinha dado: a explicação e a
      // leitura eram daquele sentido (行 háng ≠ xíng) e saem. A leitura passa
      // a ser a do sentido escolhido, quando ele tem uma.
      const replacedAnalysis =
        chosenBy === 'usuario' && occurrence.senseId !== null && occurrence.senseId !== sense.id
          ? { explanationPt: null, explanationEn: null, reading: sense.reading }
          : {}

      occurrence.merge({
        cardId: target.id,
        senseId: sense.id,
        status: 'resolvida',
        senseChosenBy: chosenBy,
        ...replacedAnalysis,
        ...analysis,
      })
      await occurrence.save()

      // a frase vira uma nota do sentido; a do card de antes sai, se ficou sem marca
      const text = await Text.ownedBy(user, { client: trx })
        .where('texts.id', occurrence.textId)
        .firstOrFail()
      const { note } = await this.notes.ensure(
        user,
        {
          card: target,
          sense,
          sentence: occurrence.sentence,
          term: text.body.slice(occurrence.charStart, occurrence.charEnd),
          occurrenceId: occurrence.id,
        },
        trx
      )
      if (current.id !== target.id) {
        await this.notes.release(user, current.id, occurrence.sentence, trx)
      }

      // um "já sei" que chega ao card do sentido deixa o sentido sabido
      await this.syncKnown(target, trx)
      if (current.id !== target.id) await this.cleanup(current, trx)
      return { occurrence, generating: note.status === 'gerando' }
    })

    if (result.generating) this.cardQueue.schedule(user)
    return result.occurrence
  }

  /**
   * "Já sei" (true) ou "voltar a estudar" (false) nesta marca. O que fica
   * sabido é o SENTIDO dela: o card do sentido sai da fila (com o
   * histórico). Enquanto o sentido está a definir, a marca espera a análise
   * (ou a escolha à mão), e o sentido fica sabido quando ela chega.
   *
   * Voltar a estudar vale para o sentido inteiro: todas as marcas do card
   * deixam de dizer "já sei", e ele volta para a fila.
   */
  async setKnown(user: Owner, occurrenceId: number, known: boolean): Promise<Occurrence> {
    return db.transaction(async (trx) => {
      const occurrence = await Occurrence.ownedBy(user, { client: trx })
        .where('occurrences.id', occurrenceId)
        .forUpdate()
        .firstOrFail()
      const card = await this.lockCard(user, occurrence.cardId, trx)

      if (known) {
        occurrence.known = true
        await occurrence.save()
      } else {
        await this.forget(user, card, trx)
        occurrence.known = false
      }
      await this.syncKnown(card, trx)
      return occurrence
    })
  }

  /** "Voltar a estudar" pelo card (tela Baralhos): o sentido volta para a fila. */
  async forgetCard(user: Owner, cardId: number) {
    return db.transaction(async (trx) => {
      const card = await this.lockCard(user, cardId, trx)
      await this.forget(user, card, trx)
      await this.syncKnown(card, trx)
      return card
    })
  }

  private async forget(user: Owner, card: Card, trx: TransactionClientContract) {
    await Occurrence.ownedBy(user, { client: trx })
      .where('card_id', card.id)
      .where('known', true)
      .update({ known: false })
  }

  /**
   * O card está sabido quando alguma marca dele diz "já sei". No card "a
   * definir" (o sentido ainda não é conhecido), só quando TODAS dizem: ele
   * fica fora da fila enquanto espera a análise, mas uma marca para estudar
   * na mesma palavra o devolve à fila.
   */
  private async syncKnown(card: Card, trx: TransactionClientContract) {
    const rows: { known: boolean }[] = await trx
      .from('occurrences')
      .where('card_id', card.id)
      .select('known')
    const knownCount = rows.filter((row) => row.known).length
    const known = knownCount > 0 && (card.senseId !== null || knownCount === rows.length)

    if (known === card.known) return
    card.useTransaction(trx)
    card.knownAt = known ? DateTime.fromJSDate(this.clock.now()) : null
    await card.save()
  }

  /** A análise não deu: o usuário escolhe o sentido à mão. */
  async markUnanalyzed(user: Owner, occurrenceIds: number[]) {
    if (occurrenceIds.length === 0) return
    await Occurrence.ownedBy(user)
      .whereIn('occurrences.id', occurrenceIds)
      .where('status', 'analisando')
      .update({ status: 'sem_analise' })
  }

  /** Arquivar: o card sai da fila e mantém o histórico e as ocorrências. */
  async archive(user: Owner, cardId: number) {
    const card = await Card.ownedBy(user).where('cards.id', cardId).firstOrFail()
    if (!card.archivedAt) {
      card.archivedAt = DateTime.fromJSDate(this.clock.now())
      await card.save()
    }
    return card
  }

  private lockCard(user: Owner, cardId: number, trx: TransactionClientContract) {
    return Card.ownedBy(user, { client: trx }).where('cards.id', cardId).forUpdate().firstOrFail()
  }

  /**
   * Card sem ocorrência: sem revisão (nenhum card das frases dele foi
   * respondido) é apagado; com revisão é arquivado.
   */
  private async cleanup(card: Card, trx: TransactionClientContract): Promise<UnmarkResult['card']> {
    const left = await Occurrence.query({ client: trx }).where('card_id', card.id).first()
    // sem a marca que dizia "já sei", o sentido pode deixar de estar sabido
    await this.syncKnown(card, trx)
    if (left) return 'kept'

    if (!(await this.notes.reviewed(trx, { cardId: card.id }))) {
      await card.delete()
      return 'deleted'
    }

    card.archivedAt = DateTime.fromJSDate(this.clock.now())
    await card.save()
    return 'archived'
  }
}
