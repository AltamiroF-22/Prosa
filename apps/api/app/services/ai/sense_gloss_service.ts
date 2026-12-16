import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import AiCall, { type AiCallStatus } from '#models/ai_call'
import type Sense from '#models/sense'
import type { GlossPtSource } from '#models/sense'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService, { type AiKey } from '#services/ai/ai_key_service'
import { AiError, type AiUsage } from '#services/ai/ai_provider'
import {
  GLOSS_RESPONSE_SCHEMA,
  MAX_SENSES_PER_CALL,
  glossPrompt,
  glossSystemPrompt,
  parseGlosses,
} from '#services/ai/sense_gloss'
import Clock from '#services/clock'

/** Como aparece em ai_calls.purpose. */
export const GLOSS_PURPOSE = 'significado'

/** A palavra dos sentidos, como a IA precisa. */
export interface GlossLexeme {
  id: number
  term: string
  language: Sense['language']
}

type Outcome = { glosses: Map<number, string> } | { next: 'key' | 'retry' | 'stop' }

/**
 * O significado em português dos sentidos (VUL-45, opção B): gerado pela
 * IA na primeira vez que alguém precisa (o painel da marca, o "não é esse")
 * e guardado no próprio sentido, para todos: quem pede depois já recebe do
 * banco, sem chamar a IA. Fica `gloss_pt_source = 'ia'`, e o admin corrige
 * com `node ace senses:gloss-pt`.
 *
 * - Um pedido por palavra, com todos os sentidos dela sem o português.
 * - Nunca sobrescreve: grava só onde `gloss_pt` ainda é nulo (o do admin, ou
 *   o de outro pedido que chegou antes, fica).
 * - Chaves e limites da análise (AiKeyService.keys): a chave de quem pediu
 *   e depois a do app, com os limites de gasto. Cada chamada entra em
 *   ai_calls com `purpose = 'significado'`.
 * - Sem IA, nada trava: o sentido continua sem o português e quem pediu vê
 *   o que já havia (o inglês).
 */
@inject()
export default class SenseGlossService {
  /** Pedidos em andamento por palavra: quem chega junto espera o mesmo. */
  private static pending = new Map<number, Promise<void>>()

  constructor(
    private clock: Clock,
    private aiKeys: AiKeyService
  ) {}

  /**
   * Garante o português dos sentidos (todos da mesma palavra). Os que
   * ganharem o significado são atualizados no próprio objeto.
   */
  async ensure(user: Owner, lexeme: GlossLexeme, senses: Sense[]) {
    if (!senses.some((sense) => !sense.glossPt)) return

    const running = SenseGlossService.pending.get(lexeme.id)
    if (running) {
      await running
    } else {
      const missing = senses.filter((sense) => !sense.glossPt).slice(0, MAX_SENSES_PER_CALL)
      const job = this.generate(user, lexeme, missing).finally(() =>
        SenseGlossService.pending.delete(lexeme.id)
      )
      SenseGlossService.pending.set(lexeme.id, job)
      await job
    }

    await this.refresh(senses)
  }

  /** Lê de novo o português (o que este pedido ou outro gravou). */
  private async refresh(senses: Sense[]) {
    const ids = senses.filter((sense) => !sense.glossPt).map((sense) => sense.id)
    if (ids.length === 0) return
    const rows: { id: number; gloss_pt: string | null; gloss_pt_source: GlossPtSource | null }[] =
      await db.from('senses').whereIn('id', ids).select('id', 'gloss_pt', 'gloss_pt_source')
    const byId = new Map(rows.map((row) => [row.id, row]))
    for (const sense of senses) {
      const row = byId.get(sense.id)
      if (!row?.gloss_pt) continue
      sense.glossPt = row.gloss_pt
      sense.glossPtSource = row.gloss_pt_source
    }
  }

  private async generate(user: Owner, lexeme: GlossLexeme, senses: Sense[]) {
    const request = {
      lexeme,
      ids: senses.map((sense) => sense.id),
      system: glossSystemPrompt(lexeme.language),
      prompt: glossPrompt(
        lexeme.language,
        lexeme.term,
        senses.map((sense) => ({
          id: sense.id,
          partOfSpeech: sense.partOfSpeech,
          reading: sense.reading,
          glossEn: sense.glossEn,
        }))
      ),
    }

    const keys = await this.aiKeys.keys(user)
    let attempts = 0
    for (let k = 0; k < keys.length && attempts < 2;) {
      const key = keys[k]
      // as do app vêm por último: no limite, nenhuma serve
      if (key.owner === 'app' && (await this.aiKeys.appKeyBlocked(user))) return

      const outcome = await this.call(user, request, key)
      if ('glosses' in outcome) {
        await this.save(outcome.glosses)
        return
      }
      if (outcome.next === 'key') k++
      else if (outcome.next === 'retry') attempts++
      else return
    }
  }

  /** Grava só onde ainda não há português (nunca troca o que já existe). */
  private async save(glosses: Map<number, string>) {
    for (const [id, gloss] of glosses) {
      await db
        .from('senses')
        .where('id', id)
        .whereNull('gloss_pt')
        .update({ gloss_pt: gloss, gloss_pt_source: 'ia', updated_at: this.clock.now() })
    }
  }

  private async call(
    user: Owner,
    request: { lexeme: GlossLexeme; ids: number[]; system: string; prompt: string },
    key: AiKey
  ): Promise<Outcome> {
    let response
    try {
      response = await key.provider.json({
        apiKey: key.apiKey,
        system: request.system,
        prompt: request.prompt,
        schema: GLOSS_RESPONSE_SCHEMA,
        maxTokens: 4000,
      })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      const status: AiCallStatus =
        error.code === 'recusada' ? 'recusada' : error.code === 'invalida' ? 'invalida' : 'erro'
      await this.record(user, request, key, status, error.usage)
      logger.warn(
        { code: error.code, provider: key.provider.name, keyOwner: key.owner },
        'significado em português falhou'
      )
      if (error.code === 'invalida') return { next: 'retry' }
      if (error.code === 'recusada') return { next: 'stop' }
      return { next: 'key' }
    }

    const glosses = await parseGlosses(response.json, request.ids)
    await this.record(user, request, key, glosses ? 'ok' : 'invalida', response.usage)
    return glosses ? { glosses } : { next: 'retry' }
  }

  private async record(
    user: Owner,
    request: { lexeme: GlossLexeme; ids: number[] },
    { provider, owner }: AiKey,
    status: AiCallStatus,
    usage: AiUsage
  ) {
    await AiCall.create({
      userId: user.id,
      language: request.lexeme.language,
      textId: null,
      provider: provider.name,
      model: provider.model,
      purpose: GLOSS_PURPOSE,
      keyOwner: owner,
      items: request.ids.length,
      status,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: provider.costUsd(usage).toFixed(6),
      createdAt: DateTime.fromJSDate(this.clock.now()),
    })
  }
}
