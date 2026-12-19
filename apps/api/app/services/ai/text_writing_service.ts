import { inject } from '@adonisjs/core'
import logger from '@adonisjs/core/services/logger'
import { DateTime } from 'luxon'
import {
  UNSET_LEVEL,
  getLanguageAdapter,
  type LanguageCode,
  type SourceSummary,
  type TextLength,
  type TextTopic,
  type TranslationErrorCode,
} from '@prosa/shared'
import TextWritingUnavailableException from '#exceptions/text_writing_unavailable_exception'
import AiCall, { type AiCallStatus } from '#models/ai_call'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import Source from '#models/source'
import type { Owner } from '#models/mixins/owned_by_user'
import AiKeyService, { type AiKey } from '#services/ai/ai_key_service'
import { AiError, type AiUsage } from '#services/ai/ai_provider'
import {
  MAX_PREVIOUS_TITLES,
  MAX_STUDIED_IN_PROMPT,
  MAX_VOCABULARY_IN_PROMPT,
  WRITING_SCHEMA,
  checkWriting,
  parseWriting,
  writingPrompt,
  writingSystemPrompt,
  type WritingInput,
  type Written,
} from '#services/ai/text_writing'
import Clock from '#services/clock'
import SourceService from '#services/reading/source_service'
import TextAnalyzer from '#services/reading/text_analyzer'

/** Como aparece em ai_calls.purpose. */
export const WRITING_PURPOSE = 'texto'

export interface WriteTextData {
  language: LanguageCode
  topic: TextTopic
  length: TextLength
  /** Palavras que o texto precisa usar (o texto do dia, VUL-29). */
  focusWords?: string[]
}

/** O que uma chamada deu: o texto, ou o que fazer em seguida. */
type Outcome =
  { written: Written } | { next: 'key' | 'stop' } | { next: 'retry'; replace: string[] }

/**
 * O texto escrito pela IA no nível da pessoa (VUL-50), fora do core. Quem
 * ainda não tem o que colar pede um texto sobre um tema; ele vira uma fonte
 * comum (o mesmo `SourceService.create` do colar, com `origin = 'ia'`), com
 * o próprio baralho.
 *
 * - A IA recebe o nível da pessoa, o nível do dicionário que ela conhece
 *   (`adapter.assumedKnownLevel`), o vocabulário desse nível (quando cabe no
 *   pedido) e as palavras que ela já estuda;
 * - o servidor confere com o dicionário (`TextAnalyzer`, a mesma regra da
 *   dificuldade, VUL-49): o tamanho e as palavras novas até
 *   `WRITING_MAX_NEW_PERCENT`. Fora disso, pede mais uma vez, dizendo quais
 *   palavras trocar; na segunda, desiste (503);
 * - mesmas chaves e limites da análise (`AiKeyService.keys`), ai_calls com
 *   `purpose = 'texto'`.
 *
 * É o mesmo motor do "texto do dia com as palavras da fila" (VUL-29), que
 * entra por `focusWords` no lugar do tema.
 */
@inject()
export default class TextWritingService {
  constructor(
    private clock: Clock,
    private aiKeys: AiKeyService,
    private analyzer: TextAnalyzer,
    private sources: SourceService
  ) {}

  async write(user: Owner, data: WriteTextData): Promise<SourceSummary> {
    const input = await this.input(user, data)
    const written = await this.generate(user, input)
    return this.sources.create(user, {
      language: data.language,
      title: written.title,
      kind: 'texto',
      body: written.text,
      origin: 'ia',
    })
  }

  private async input(user: Owner, data: WriteTextData): Promise<WritingInput> {
    const adapter = getLanguageAdapter(data.language)
    const level = (await this.sources.personLevel(user, data.language)) ?? UNSET_LEVEL
    const targetLevel = adapter.assumedKnownLevel[level]
    const levels = adapter.wordLevels.slice(0, adapter.wordLevels.indexOf(targetLevel) + 1)

    // o vocabulário do nível só vai inteiro quando cabe (o iniciante: HSK 1, A1)
    const vocabulary = Lexeme.query()
      .whereNull('owner_user_id')
      .where('language', data.language)
      .whereNot('kind', 'phrase')
      .whereIn('level', levels)
    const [{ $extras: count }] = await vocabulary.clone().count('* as total')
    let vocabularyTerms: string[] | null = null
    if (Number(count.total) <= MAX_VOCABULARY_IN_PROMPT) {
      const lexemes = await vocabulary.orderByRaw('frequency_rank asc nulls last').select('term')
      vocabularyTerms = lexemes.map((lexeme) => lexeme.term)
    }

    const cards = await Card.ownedBy(user)
      .where('cards.language', data.language)
      .whereNull('cards.archived_at')
      .preload('lexeme')
      .orderBy('cards.id', 'desc')
      .limit(MAX_STUDIED_IN_PROMPT * 2)
    const studied = [...new Set(cards.map((card) => card.lexeme.term))].slice(
      0,
      MAX_STUDIED_IN_PROMPT
    )

    const previous = await Source.ownedBy(user)
      .where('sources.language', data.language)
      .where('sources.origin', 'ia')
      .orderBy('sources.id', 'desc')
      .limit(MAX_PREVIOUS_TITLES)

    return {
      language: data.language,
      level,
      targetLevel: adapter.levelLabel(targetLevel),
      vocabulary: vocabularyTerms,
      studied,
      topic: data.topic,
      length: data.length,
      focusWords: data.focusWords ?? [],
      previousTitles: previous.map((source) => source.title),
      replaceWords: [],
    }
  }

  /**
   * Até duas respostas que contam (a segunda com as palavras a trocar); as
   * chaves que falham passam a vez. As do app só entram fora do limite.
   */
  private async generate(user: Owner, input: WritingInput): Promise<Written> {
    const keys = await this.aiKeys.keys(user)
    let blocked: TranslationErrorCode | null = null
    let tried = false
    let attempts = 0
    let current = input

    for (let k = 0; k < keys.length && attempts < 2;) {
      const key = keys[k]
      if (key.owner === 'app') {
        blocked ??= await this.aiKeys.appKeyBlocked(user)
        if (blocked) break // as do app vêm por último: nenhuma serve
      }

      tried = true
      const outcome = await this.call(user, current, key)
      if ('written' in outcome) return outcome.written
      if (outcome.next === 'key') k++
      else if (outcome.next === 'retry') {
        attempts++
        current = { ...input, replaceWords: outcome.replace }
      } else break
    }

    throw new TextWritingUnavailableException(
      tried ? 'indisponivel' : (blocked ?? 'nao_configurado')
    )
  }

  private async call(user: Owner, input: WritingInput, key: AiKey): Promise<Outcome> {
    let response
    try {
      response = await key.provider.json({
        apiKey: key.apiKey,
        system: writingSystemPrompt(input.language),
        prompt: writingPrompt(input),
        schema: WRITING_SCHEMA,
        maxTokens: 4000,
      })
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      const status: AiCallStatus =
        error.code === 'recusada' ? 'recusada' : error.code === 'invalida' ? 'invalida' : 'erro'
      await this.record(user, input.language, key, status, error.usage)
      logger.warn(
        { code: error.code, provider: key.provider.name, keyOwner: key.owner },
        'texto no nível da pessoa falhou'
      )
      if (error.code === 'invalida') return { next: 'retry', replace: [] }
      if (error.code === 'recusada') return { next: 'stop' }
      return { next: 'key' }
    }

    const written = await parseWriting(response.json)
    if (!written) {
      await this.record(user, input.language, key, 'invalida', response.usage)
      return { next: 'retry', replace: [] }
    }

    // a conferência do servidor: o tamanho e as palavras fora do nível
    const analysis = await this.analyzer.analyze(user, input.language, written.text)
    const difficulty = this.analyzer.difficulty(input.language, analysis, input.level)
    const problem = checkWriting(input.length, difficulty)
    await this.record(user, input.language, key, problem ? 'invalida' : 'ok', response.usage)
    if (!problem) return { written }

    logger.info(
      { problem, newPercent: difficulty.newPercent, words: difficulty.wordCount },
      'texto escrito pela IA fora do nível: pede de novo'
    )
    return {
      next: 'retry',
      replace:
        problem === 'nivel' ? this.analyzer.newTerms(input.language, analysis, input.level) : [],
    }
  }

  private async record(
    user: Owner,
    language: LanguageCode,
    { provider, owner }: AiKey,
    status: AiCallStatus,
    usage: AiUsage
  ) {
    await AiCall.create({
      userId: user.id,
      language,
      textId: null,
      provider: provider.name,
      model: provider.model,
      purpose: WRITING_PURPOSE,
      keyOwner: owner,
      items: 1,
      status,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: provider.costUsd(usage).toFixed(6),
      createdAt: DateTime.fromJSDate(this.clock.now()),
    })
  }
}
