import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import { errors } from '@vinejs/vine'
import {
  getLanguageAdapter,
  sentenceAround,
  type DefinitionView,
  type GlanceView,
  type GlossLang,
  type HelpKind,
  type LanguageCode,
  type LexemeKind,
  type MarkView,
  type RevealResult,
  type SenseChoice,
  type TextView,
} from '@prosa/shared'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import Occurrence from '#models/occurrence'
import Sense from '#models/sense'
import Text from '#models/text'
import type { Owner } from '#models/mixins/owned_by_user'
import SenseGlossService from '#services/ai/sense_gloss_service'
import OccurrenceService from '#services/reading/occurrence_service'
import {
  explanationTexts,
  inLanguage,
  notInLanguage,
  senseTexts,
  senseView,
} from '#services/reading/sense_view'
import CharacterReadingService from '#services/reading/character_reading_service'
import TextAnalyzer from '#services/reading/text_analyzer'
import LanguageSettingsService from '#services/study/language_settings_service'
import { progressOf, wordState } from '#services/study/card_progress'

/** Trecho mais longo que dá para marcar de uma vez, em caracteres. */
const MAX_MARK_CHARS = 300

// Os formatos de resposta (TextView, MarkView, RevealResult…) ficam em
// @prosa/shared, para a API e o front usarem os mesmos tipos. No MarkView,
// a leitura e as traduções NÃO vêm: só pelo reveal, que é contado.

function invalid(field: string, rule: string, message: string) {
  return new errors.E_VALIDATION_ERROR([{ field, rule, message }])
}

/**
 * O leitor: abrir um texto, marcar e desmarcar, escolher o sentido, pedir
 * ajuda e registrar até onde se leu. Tudo parte de Model.ownedBy(user):
 * texto de outro usuário não é achado (404).
 */
@inject()
export default class ReadingService {
  constructor(
    private analyzer: TextAnalyzer,
    private occurrences: OccurrenceService,
    private glosses: SenseGlossService,
    private characters: CharacterReadingService,
    private settings: LanguageSettingsService
  ) {}

  private findText(user: Owner, textId: number) {
    return Text.ownedBy(user).where('texts.id', textId).preload('source').firstOrFail()
  }

  async show(user: Owner, textId: number): Promise<TextView> {
    const text = await this.findText(user, textId)
    const occurrences = await Occurrence.ownedBy(user)
      .where('occurrences.text_id', text.id)
      .preload('card', (card) => card.preload('lexeme').preload('sense'))
      .orderBy('char_start')

    // as marcas com o sentido sabido contam na cobertura: ali o sentido é o certo
    const knownSpans = occurrences
      .filter((occurrence) => occurrence.card.known)
      .map((occurrence) => ({ start: occurrence.charStart, end: occurrence.charEnd }))
    const analysis = await this.analyzer.analyze(user, text.language, text.body, knownSpans)

    // A cobertura muda conforme o usuário aprende; o leitor a mantém em dia
    if (analysis.coverage !== text.coverage || analysis.wordCount !== text.wordCount) {
      text.coverage = analysis.coverage
      text.wordCount = analysis.wordCount
      await text.save()
    }

    // A cor de uma palavra marcada vem do card do sentido marcado AQUI (e das frases dele)
    const progress = await progressOf(
      user,
      occurrences.map((occurrence) => occurrence.cardId)
    )
    const wordMarks = new Map(
      occurrences
        .filter((occurrence) => occurrence.card.lexeme.kind !== 'phrase')
        .map((occurrence) => [`${occurrence.charStart}:${occurrence.charEnd}`, occurrence])
    )
    const colored = analysis.tokens.map((token) => {
      const mark = wordMarks.get(`${token.start}:${token.end}`)
      return mark
        ? { ...token, markId: mark.id, state: wordState(mark.card, progress.get(mark.cardId)) }
        : token
    })

    // O pinyin sobre o texto (VUL-46): na palavra marcada, a leitura do sentido dela aqui
    const markedReadings = new Map<string, string>()
    for (const [position, occurrence] of wordMarks) {
      const reading = occurrence.card.sense?.reading
      if (reading) markedReadings.set(position, reading)
    }
    const tokens = await this.characters.annotate(user, text.language, colored, markedReadings)

    return {
      text: {
        id: text.id,
        sourceId: text.sourceId,
        language: text.language,
        title: text.source.title,
        kind: text.source.kind,
        url: text.source.url,
        author: text.source.author,
        body: text.body,
        wordCount: text.wordCount,
        progress: text.progress,
        coverage: text.coverage,
      },
      tokens,
      marks: occurrences.map((occurrence) => ({
        id: occurrence.id,
        cardId: occurrence.cardId,
        start: occurrence.charStart,
        end: occurrence.charEnd,
        kind: occurrence.card.lexeme.kind,
        state: wordState(occurrence.card, progress.get(occurrence.cardId)),
        status: occurrence.status,
      })),
    }
  }

  /**
   * Marca a palavra ou o trecho que cobre [charStart, charEnd). O termo é
   * recortado do texto original no servidor, ajustado às bordas das
   * palavras. Uma palavra só = lexema do tipo "word"; várias = "phrase".
   * Se o dicionário não tem o termo, ele vira um lexema do usuário. Marcar
   * não chama a IA: a análise do sentido vem depois, pela fila.
   *
   * Com `known`, é o "já sei (neste sentido)": a marca passa pelo mesmo
   * caminho (a análise acha o sentido, ou a pessoa escolhe), e o card do
   * sentido fica sabido, fora da fila.
   */
  async mark(
    user: Owner,
    textId: number,
    charStart: number,
    charEnd: number,
    { known = false } = {}
  ) {
    const text = await this.findText(user, textId)
    const { start, end, kind, term, found } = await this.locate(user, text, charStart, charEnd)
    const lexeme = found ?? (await this.createOwnLexeme(user, text.language, term, kind))

    const adapter = getLanguageAdapter(text.language)
    const sentence = sentenceAround(adapter, text.body, start, end)
    const { created, occurrence } = await this.occurrences.create(
      user,
      text,
      lexeme,
      { start, end, sentence: sentence.text },
      { known }
    )

    return { created, mark: await this.markView(user, occurrence.id) }
  }

  /**
   * O termo em [charStart, charEnd), ajustado às bordas das palavras, e o
   * lexema visível com ele (ou null). Não grava nada: marcar e consultar a
   * definição partem daqui.
   */
  private async locate(user: Owner, text: Text, charStart: number, charEnd: number) {
    if (charEnd > text.body.length || charStart >= charEnd) {
      throw invalid('charEnd', 'range', 'Posição fora do texto')
    }

    const adapter = getLanguageAdapter(text.language)
    const analysis = await this.analyzer.analyze(user, text.language, text.body)
    const covered = analysis.tokens.filter(
      (token) => token.isWord && token.end > charStart && token.start < charEnd
    )
    if (covered.length === 0) {
      throw invalid('charStart', 'words', 'Não há palavra nesse trecho')
    }

    const start = covered[0].start
    const end = covered.at(-1)!.end
    if (end - start > MAX_MARK_CHARS) {
      throw invalid('charEnd', 'length', `Trecho longo demais (máximo de ${MAX_MARK_CHARS} letras)`)
    }

    const kind: LexemeKind = covered.length === 1 ? 'word' : 'phrase'
    const term = adapter.normalize(text.body.slice(start, end))
    const found =
      covered.length === 1 && covered[0].lexemeId
        ? await Lexeme.visibleTo(user).where('lexemes.id', covered[0].lexemeId).first()
        : await this.findLexeme(user, text.language, term)

    return { start, end, kind, term, found }
  }

  /**
   * Consultar a palavra (ou o trecho) sem marcar: as definições no próprio
   * idioma (inglês: WordNet), com a classe gramatical de cada sentido. Não
   * cria lexema, card nem ocorrência e não conta como ajuda. A leitura não
   * vem: continua sob pedido, como no painel da marca.
   *
   * Com `glance` (o toque na palavra, VUL-47) e o andaime
   * `significado_ao_tocar` ligado, vem também o balão: a leitura e o
   * significado curto em português do sentido mais comum. O português que
   * falta é gerado uma vez e guardado no sentido, para todos (VUL-45); é a
   * única escrita, e no dicionário, nunca nos dados da pessoa.
   */
  async definition(
    user: Owner,
    textId: number,
    charStart: number,
    charEnd: number,
    { glance = false } = {}
  ): Promise<DefinitionView> {
    const text = await this.findText(user, textId)
    const { start, end, found } = await this.locate(user, text, charStart, charEnd)
    const term = { text: text.body.slice(start, end), start, end }
    const withGlance =
      glance && (await this.settings.isOn(user, text.language, 'significado_ao_tocar'))
    if (!found) {
      const empty: GlanceView = { reading: null, meaning: null, otherSenses: false }
      return {
        term,
        lexeme: null,
        senses: [],
        ...(glance ? { glance: withGlance ? empty : null } : {}),
      }
    }

    const language = found.language
    const senses = await Sense.visibleTo(user)
      .where('senses.lexeme_id', found.id)
      .orderByRaw('senses.owner_user_id is null desc')
      .orderBy('position')
      .orderBy('id')
    await found.load('glosses', (glosses) => glosses.orderBy('id'))
    let definitions = senses.flatMap((sense) => {
      const gloss = senseView(sense, language).gloss
      return gloss ? [{ partOfSpeech: sense.partOfSpeech, gloss }] : []
    })
    // sem sentidos: as definições do dicionário no próprio idioma, sem a classe
    if (definitions.length === 0) {
      definitions = found.glosses
        .filter((gloss) => gloss.lang === (language as string))
        .map((gloss) => ({ partOfSpeech: null, gloss: gloss.definition }))
    }

    return {
      term,
      lexeme: {
        id: found.id,
        term: found.term,
        kind: found.kind,
        isOwn: found.ownerUserId !== null,
      },
      senses: definitions,
      ...(glance ? { glance: withGlance ? await this.glance(user, found, senses) : null } : {}),
    }
  }

  /**
   * O balão do toque (VUL-47): o sentido mais comum é o primeiro do
   * dicionário. Não escolhe o sentido da frase: com mais de um (ou mais de
   * uma leitura), só avisa.
   */
  private async glance(user: Owner, lexeme: Lexeme, senses: Sense[]): Promise<GlanceView> {
    await lexeme.load('readings', (readings) =>
      readings.orderBy('is_primary', 'desc').orderBy('id')
    )
    const first = senses.at(0)
    if (first) await this.glosses.ensure(user, lexeme, [first])

    const gloss = (lang: GlossLang) => lexeme.glosses.find((item) => item.lang === lang)?.definition
    const pt = first ? first.glossPt : gloss('pt')
    const en = first ? first.glossEn : gloss('en')
    const meaning = pt
      ? { lang: 'pt' as const, text: pt }
      : en
        ? { lang: 'en' as const, text: en }
        : null

    return {
      reading: first?.reading ?? lexeme.readings.at(0)?.reading ?? null,
      meaning,
      otherSenses: senses.length > 1 || (senses.length === 0 && lexeme.readings.length > 1),
    }
  }

  /** O painel de uma marca, sem a ajuda escondida. */
  async markView(user: Owner, occurrenceId: number): Promise<MarkView> {
    const occurrence = await Occurrence.ownedBy(user)
      .where('occurrences.id', occurrenceId)
      .preload('text')
      .firstOrFail()
    const card = await Card.ownedBy(user)
      .where('cards.id', occurrence.cardId)
      .preload('lexeme', (lexeme) => lexeme.preload('readings').preload('glosses'))
      .firstOrFail()
    const lexeme = card.lexeme
    const sense = occurrence.senseId
      ? await Sense.visibleTo(user).where('senses.id', occurrence.senseId).first()
      : null

    const explanations = explanationTexts(occurrence)
    const progress = await progressOf(user, [card.id])
    const analyzed = occurrence.status === 'resolvida' && occurrence.senseChosenBy !== null
    const suggestion =
      occurrence.suggestedStart !== null && occurrence.suggestedEnd !== null
        ? {
            start: occurrence.suggestedStart,
            end: occurrence.suggestedEnd,
            text: occurrence.text.body.slice(occurrence.suggestedStart, occurrence.suggestedEnd),
          }
        : null

    return {
      occurrence: {
        id: occurrence.id,
        start: occurrence.charStart,
        end: occurrence.charEnd,
        sentence: occurrence.sentence,
        status: occurrence.status,
        senseChosenBy: occurrence.senseChosenBy,
        known: occurrence.known,
      },
      sense: sense ? senseView(sense, lexeme.language) : null,
      analysis:
        analyzed || occurrence.dictionaryForm
          ? {
              dictionaryForm: occurrence.dictionaryForm,
              register: occurrence.register,
              explanation: inLanguage(explanations, lexeme.language),
              suggestion,
            }
          : null,
      card: {
        id: card.id,
        state: wordState(card, progress.get(card.id)),
        helpReveals: card.helpReveals,
        archived: card.archived,
        known: card.known,
      },
      lexeme: {
        id: lexeme.id,
        term: lexeme.term,
        kind: lexeme.kind,
        isOwn: lexeme.ownerUserId !== null,
        // definição no próprio idioma (monolíngue) aparece direto
        definitions: lexeme.glosses
          .filter((gloss) => gloss.lang === (lexeme.language as string))
          .map((gloss) => gloss.definition),
        hasReading: Boolean(occurrence.reading || sense?.reading) || lexeme.readings.length > 0,
        // com sentido, sempre: o português que falta é gerado no reveal
        hasTranslation: sense
          ? true
          : lexeme.glosses.some((gloss) => gloss.lang !== (lexeme.language as string)),
      },
    }
  }

  /**
   * Os sentidos possíveis da palavra marcada ("não é esse"): os do
   * dicionário e os criados para este usuário. Quando a lista traz
   * tradução (mandarim), abrir conta como um pedido de ajuda no card.
   */
  async senses(user: Owner, occurrenceId: number): Promise<SenseChoice[]> {
    const occurrence = await this.occurrences.find(user, occurrenceId)
    const card = await Card.ownedBy(user)
      .where('cards.id', occurrence.cardId)
      .preload('lexeme')
      .firstOrFail()
    const language = card.lexeme.language

    const senses = await Sense.visibleTo(user)
      .where('senses.lexeme_id', card.lexemeId)
      .orderByRaw('senses.owner_user_id is null desc')
      .orderBy('position')
      .orderBy('id')
    // o português de cada sentido: gerado na primeira vez e guardado para todos
    await this.glosses.ensure(user, card.lexeme, senses)

    const choices = senses.map((sense) => ({
      ...senseView(sense, language),
      reading: sense.reading,
      translation: notInLanguage(senseTexts(sense), language)[0]?.text ?? null,
      current: sense.id === occurrence.senseId,
    }))

    if (choices.some((choice) => choice.translation)) {
      await db.from('cards').where('id', card.id).increment('help_reveals', 1)
    }
    return choices
  }

  /** Aceitar o trecho maior sugerido pela IA: marca o trecho e desmarca o antigo. */
  async acceptSuggestion(user: Owner, occurrenceId: number) {
    const occurrence = await this.occurrences.find(user, occurrenceId)
    if (occurrence.suggestedStart === null || occurrence.suggestedEnd === null) {
      throw invalid('occurrence', 'suggestion', 'Esta marca não tem trecho sugerido')
    }
    const result = await this.mark(
      user,
      occurrence.textId,
      occurrence.suggestedStart,
      occurrence.suggestedEnd
    )
    if (result.mark.occurrence.id !== occurrence.id) {
      await this.occurrences.unmark(user, occurrence.id)
    }
    return result
  }

  /**
   * Ajuda sob pedido: devolve a leitura ou as traduções do card e soma um
   * em help_reveals. É o único caminho pelo qual a ajuda chega ao leitor.
   * Com a ocorrência, a leitura é a escolhida naquele texto e a tradução
   * inclui a explicação em contexto.
   */
  async reveal(
    user: Owner,
    cardId: number,
    what: HelpKind,
    occurrenceId?: number
  ): Promise<RevealResult> {
    const card = await Card.ownedBy(user)
      .where('cards.id', cardId)
      .preload('lexeme', (lexeme) =>
        lexeme
          .preload('readings', (readings) => readings.orderBy('is_primary', 'desc').orderBy('id'))
          .preload('glosses', (glosses) => glosses.orderBy('id'))
      )
      .firstOrFail()
    const occurrence = occurrenceId
      ? await Occurrence.ownedBy(user)
          .where('occurrences.id', occurrenceId)
          .where('card_id', card.id)
          .firstOrFail()
      : null
    const senseId = occurrence?.senseId ?? card.senseId
    const sense = senseId ? await Sense.visibleTo(user).where('senses.id', senseId).first() : null
    // o significado em português do sentido: gerado na primeira vez e guardado para todos
    if (sense && what === 'translation') await this.glosses.ensure(user, card.lexeme, [sense])

    await db.from('cards').where('id', card.id).increment('help_reveals', 1)
    const lexeme = card.lexeme
    const chosenReading = occurrence?.reading ?? sense?.reading ?? null

    return {
      cardId: card.id,
      helpReveals: card.helpReveals + 1,
      what,
      readings:
        what !== 'reading'
          ? []
          : chosenReading
            ? [{ reading: chosenReading, isPrimary: true }]
            : lexeme.readings.map((reading) => ({
                reading: reading.reading,
                isPrimary: reading.isPrimary,
              })),
      translations:
        what !== 'translation'
          ? []
          : sense
            ? notInLanguage(senseTexts(sense), lexeme.language).map((item) => ({
                lang: item.lang,
                definition: item.text,
              }))
            : lexeme.glosses
                .filter((gloss) => gloss.lang !== (lexeme.language as string))
                .map((gloss) => ({ lang: gloss.lang, definition: gloss.definition })),
      explanations:
        what === 'translation' && occurrence
          ? notInLanguage(explanationTexts(occurrence), lexeme.language)
          : [],
    }
  }

  /** Progresso de leitura (0 a 100). Só aumenta. */
  async progress(user: Owner, textId: number, progress: number) {
    const text = await this.findText(user, textId)
    if (progress > text.progress) {
      text.progress = progress
      await text.save()
    }
    return { textId: text.id, progress: text.progress }
  }

  /** Lexema visível com esse termo: o que já tem card, o compartilhado, o do usuário. */
  private async findLexeme(user: Owner, language: LanguageCode, term: string) {
    const candidates = await Lexeme.visibleTo(user)
      .where('lexemes.language', language)
      .whereRaw('lower(lexemes.term) = ?', [term.toLowerCase()])
    if (candidates.length === 0) return null

    const withCard = await Card.ownedBy(user).whereIn(
      'lexeme_id',
      candidates.map((candidate) => candidate.id)
    )
    return (
      candidates.find((candidate) => withCard.some((card) => card.lexemeId === candidate.id)) ??
      candidates.find((candidate) => candidate.ownerUserId === null) ??
      candidates[0]
    )
  }

  private async createOwnLexeme(
    user: Owner,
    language: LanguageCode,
    term: string,
    kind: LexemeKind
  ) {
    return Lexeme.create({
      language,
      term,
      sense: '',
      kind,
      level: null,
      frequencyRank: null,
      ownerUserId: user.id,
    })
  }
}
