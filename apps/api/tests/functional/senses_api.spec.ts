import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import type { LanguageCode } from '@prosa/shared'
import aiConfig from '#config/ai'
import AiCall from '#models/ai_call'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import LexemeReading from '#models/lexeme_reading'
import Occurrence from '#models/occurrence'
import Sense from '#models/sense'
import type User from '#models/user'
import Ai from '#services/ai/ai'
import SenseAnalysisService from '#services/ai/sense_analysis_service'
import Clock, { FixedClock } from '#services/clock'
import OccurrenceService from '#services/reading/occurrence_service'
import FakeAiProvider, { type FakeMark } from '#tests/fakes/fake_ai_provider'
import { createUser } from '#tests/helpers'
import { answerSenseCard, queueSenseCardIds } from '#tests/review_helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

/** Uma palavra do dicionário compartilhado com os sentidos dados, na ordem. */
async function word(
  language: LanguageCode,
  term: string,
  senses: { gloss: string; reading?: string }[],
  readings: string[] = []
) {
  const lexeme = await Lexeme.create({
    language,
    term,
    sense: '',
    kind: 'word',
    level: null,
    frequencyRank: null,
    ownerUserId: null,
  })
  for (const [index, reading] of readings.entries()) {
    await LexemeReading.create({ lexemeId: lexeme.id, language, reading, isPrimary: index === 0 })
  }
  const created: Sense[] = []
  for (const [position, sense] of senses.entries()) {
    created.push(
      await Sense.create({
        lexemeId: lexeme.id,
        language,
        reading: sense.reading ?? null,
        partOfSpeech: null,
        glossEn: sense.gloss,
        glossPt: null,
        source: language === 'zh' ? 'cc-cedict' : 'oewn',
        sourceRef: `${term}-${position}`,
        position,
        ownerUserId: null,
      })
    )
  }
  return { lexeme, senses: created }
}

async function paste(client: ApiClient, user: User, language: LanguageCode, body: string) {
  const response = await client
    .post('/sources')
    .json({ language, title: 'Texto', kind: 'texto', body })
    .loginAs(user)
  response.assertStatus(201)
  return data(response).textId as number
}

/** Marca a n-ésima ocorrência (a partir de 0) de `term` no texto. */
async function mark(
  client: ApiClient,
  user: User,
  textId: number,
  body: string,
  term: string,
  nth = 0
) {
  let at = -1
  for (let i = 0; i <= nth; i++) at = body.indexOf(term, at + 1)
  const response = await client
    .post(`/texts/${textId}/marks`)
    .json({ charStart: at, charEnd: at + term.length })
    .loginAs(user)
  response.assertStatus(201)
  return data(response)
}

async function statusOf(occurrenceId: number) {
  const occurrence = await Occurrence.findOrFail(occurrenceId)
  return occurrence.status
}

async function analyze(user: User, textId: number) {
  const service = await app.container.make(SenseAnalysisService)
  return service.analyzeText(user, textId)
}

function useAi(provider: FakeAiProvider) {
  app.container.swap(Ai, () => Ai.with(provider))
  return provider
}

const cardsOf = (user: User) => Card.ownedBy(user).preload('occurrences').orderBy('id')

test.group('Sentidos: marcar, analisar e montar o baralho', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => {
      app.container.restore(Clock)
      app.container.restore(Ai)
    }
  })

  test('mesma palavra em dois sentidos = dois cards; mesmo sentido em dois textos = um card', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word('en', 'like', [{ gloss: 'find enjoyable' }, { gloss: 'similar' }])
    const [enjoy, similar] = senses
    // a IA escolhe pelo contexto: "tea" e "music" são gostar; "rain" é parecido
    const ai = useAi(
      new FakeAiProvider((m: FakeMark) => ({
        sense_id: /tea|music/.test(m.sentence) ? enjoy.id : similar.id,
      }))
    )

    const first = 'I like tea. It looks like rain.'
    const text1 = await paste(client, ana, 'en', first)
    const a = await mark(client, ana, text1, first, 'like', 0)
    const b = await mark(client, ana, text1, first, 'like', 1)
    // marcar é instantâneo e não chama a IA
    assert.equal(a.occurrence.status, 'analisando')
    assert.isNull(a.sense)
    assert.lengthOf(ai.calls, 0)

    await analyze(ana, text1)
    // UMA chamada para as duas marcas do texto
    assert.lengthOf(ai.calls, 1)
    assert.lengthOf(ai.calls[0].marks, 2)

    const second = 'We like music.'
    const text2 = await paste(client, ana, 'en', second)
    await mark(client, ana, text2, second, 'like')
    await analyze(ana, text2)

    // dois cards (um por sentido), e nenhum card "a definir" sobrando
    const cards = await cardsOf(ana)
    assert.sameDeepMembers(
      cards.map((card) => [card.senseId, card.occurrences.length]),
      [
        [enjoy.id, 2],
        [similar.id, 1],
      ]
    )
    const enjoyCard = cards.find((card) => card.senseId === enjoy.id)!
    assert.sameMembers(
      enjoyCard.occurrences.map((occurrence) => occurrence.textId),
      [text1, text2]
    )

    const panel = data(await client.get(`/occurrences/${a.occurrence.id}`).loginAs(ana))
    assert.equal(panel.occurrence.status, 'resolvida')
    assert.equal(panel.occurrence.senseChosenBy, 'ia')
    // inglês explicado em inglês aparece direto; o português só pelo reveal
    assert.equal(panel.sense.gloss, 'find enjoyable')
    assert.equal(panel.analysis.explanation, 'explanation of like')
    assert.notInclude(JSON.stringify(panel), 'explicação de like')
    assert.isFalse(Boolean(b.sense))
  })

  test('sem IA: card com sentido a definir, e o usuário escolhe à mão', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word('en', 'like', [{ gloss: 'find enjoyable' }, { gloss: 'similar' }])
    const ai = useAi(new FakeAiProvider())
    ai.appKey = null

    const body = 'It looks like rain.'
    const textId = await paste(client, ana, 'en', body)
    const marked = await mark(client, ana, textId, body, 'like')

    assert.equal(marked.occurrence.status, 'sem_analise')
    assert.isNull(marked.sense)
    const card = await Card.findOrFail(marked.card.id)
    assert.isNull(card.senseId)

    const choices = data(
      await client.get(`/occurrences/${marked.occurrence.id}/senses`).loginAs(ana)
    )
    assert.deepEqual(
      choices.map((choice: any) => choice.gloss),
      ['find enjoyable', 'similar']
    )

    const chosen = await client
      .put(`/occurrences/${marked.occurrence.id}/sense`)
      .json({ senseId: senses[1].id })
      .loginAs(ana)
    chosen.assertStatus(200)
    assert.equal(data(chosen).occurrence.status, 'resolvida')
    assert.equal(data(chosen).occurrence.senseChosenBy, 'usuario')
    assert.equal(data(chosen).sense.gloss, 'similar')
    // o card "a definir" virou o card do sentido (mesmo id)
    assert.equal(data(chosen).card.id, card.id)
    assert.lengthOf(ai.calls, 0)
  })

  test('a escolha do usuário vence a da IA', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word('en', 'like', [{ gloss: 'find enjoyable' }, { gloss: 'similar' }])
    useAi(new FakeAiProvider())

    const body = 'It looks like rain.'
    const textId = await paste(client, ana, 'en', body)
    const marked = await mark(client, ana, textId, body, 'like')
    await client
      .put(`/occurrences/${marked.occurrence.id}/sense`)
      .json({ senseId: senses[1].id })
      .loginAs(ana)

    // a IA chega depois e diz outro sentido: não muda nada
    const service = await app.container.make(OccurrenceService)
    await service.assign(ana, marked.occurrence.id, senses[0], 'ia')

    const occurrence = await Occurrence.findOrFail(marked.occurrence.id)
    assert.equal(occurrence.senseId, senses[1].id)
    assert.equal(occurrence.senseChosenBy, 'usuario')
  })

  test('desmarcar: sem revisão apaga o card; com revisão arquiva e sai da fila; com outra ocorrência fica', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word('en', 'rain', [{ gloss: 'water falling from clouds' }])
    const ai = useAi(new FakeAiProvider())
    ai.appKey = null

    const body = 'Rain, rain, go away. The rain is cold.'
    const textId = await paste(client, ana, 'en', body)

    // sem revisão: some tudo
    const once = await mark(client, ana, textId, body, 'rain', 0)
    const removed = await client.delete(`/occurrences/${once.occurrence.id}`).loginAs(ana)
    removed.assertStatus(200)
    assert.equal(data(removed).card, 'deleted')
    assert.isNull(await Card.find(once.card.id))

    // com outra ocorrência no mesmo card: o card fica
    const a = await mark(client, ana, textId, body, 'rain', 0)
    const b = await mark(client, ana, textId, body, 'rain', 1)
    assert.equal(a.card.id, b.card.id)
    const kept = await client.delete(`/occurrences/${a.occurrence.id}`).loginAs(ana)
    assert.equal(data(kept).card, 'kept')

    // com revisão (um card da frase respondido): arquiva, sai da fila e mantém o histórico
    await client
      .put(`/occurrences/${b.occurrence.id}/sense`)
      .json({ senseId: senses[0].id })
      .loginAs(ana)
    const reviewed = await answerSenseCard(client, ana, b.card.id)
    const archived = await client.delete(`/occurrences/${b.occurrence.id}`).loginAs(ana)
    assert.equal(data(archived).card, 'archived')
    const card = await Card.findOrFail(b.card.id)
    assert.isNotNull(card.archivedAt)
    assert.equal(reviewed.reps, 1)
    assert.notInclude(await queueSenseCardIds(client, ana), b.card.id)
  })

  test('desfazer logo depois de marcar apaga a marca e o card novo', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    useAi(new FakeAiProvider())

    const body = 'Undo this.'
    const textId = await paste(client, ana, 'en', body)
    const marked = await mark(client, ana, textId, body, 'Undo')
    const undone = await client.delete(`/occurrences/${marked.occurrence.id}`).loginAs(ana)

    undone.assertStatus(200)
    const view = data(await client.get(`/texts/${textId}`).loginAs(ana))
    assert.lengthOf(view.marks, 0)
    assert.lengthOf(await Card.all(), 0)
  })

  test('resposta inválida da IA: tenta mais uma vez e, se falhar de novo, fica sem análise', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word('en', 'like', [{ gloss: 'find enjoyable' }])
    // 1ª chamada: sense_id fora da lista; 2ª: certo
    const ai = useAi(
      new FakeAiProvider((_m, attempt) => ({ sense_id: attempt === 1 ? 999_999 : senses[0].id }))
    )
    const body = 'I like it.'
    const textId = await paste(client, ana, 'en', body)
    const marked = await mark(client, ana, textId, body, 'like')

    await analyze(ana, textId)
    assert.lengthOf(ai.calls, 2)
    assert.equal(await statusOf(marked.occurrence.id), 'resolvida')

    // sempre trecho diferente do texto: duas chamadas e sem_analise
    const always = useAi(new FakeAiProvider(() => ({ marked_text: 'LIKE' })))
    const other = 'You like it.'
    const otherText = await paste(client, ana, 'en', other)
    const failed = await mark(client, ana, otherText, other, 'like')
    await analyze(ana, otherText)

    assert.lengthOf(always.calls, 2)
    const occurrence = await Occurrence.findOrFail(failed.occurrence.id)
    assert.equal(occurrence.status, 'sem_analise')
    assert.equal(occurrence.analysisAttempts, 1)
    const calls = await AiCall.query().orderBy('id')
    assert.deepEqual(
      calls.map((call) => call.status),
      ['invalida', 'ok', 'invalida', 'invalida']
    )
  })

  test('sem crédito ou provedor fora: não tenta de novo e nada trava', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const ai = useAi(new FakeAiProvider())
    ai.fail = 'sem_credito'

    const body = 'Nothing breaks.'
    const textId = await paste(client, ana, 'en', body)
    const marked = await mark(client, ana, textId, body, 'Nothing')
    await analyze(ana, textId)

    assert.lengthOf(ai.calls, 1)
    assert.equal(await statusOf(marked.occurrence.id), 'sem_analise')
    const [call] = await AiCall.all()
    assert.equal(call.status, 'erro')
    // a escolha manual continua possível (aqui não há sentido: a lista vem vazia)
    const choices = await client.get(`/occurrences/${marked.occurrence.id}/senses`).loginAs(ana)
    choices.assertStatus(200)
  })

  test('limite de gasto: no limite do dia, a IA não é chamada', async ({
    client,
    assert,
    cleanup,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await word('en', 'like', [{ gloss: 'find enjoyable' }])
    const ai = useAi(new FakeAiProvider())
    // cada chamada falsa custa US$ 0,004
    const before = aiConfig.userDailyUsd
    aiConfig.userDailyUsd = 0.004
    cleanup(() => {
      aiConfig.userDailyUsd = before
    })

    const first = 'I like it.'
    const text1 = await paste(client, ana, 'en', first)
    await mark(client, ana, text1, first, 'like')
    await analyze(ana, text1)

    const second = 'We like it.'
    const text2 = await paste(client, ana, 'en', second)
    const blocked = await mark(client, ana, text2, second, 'like')
    await analyze(ana, text2)

    assert.lengthOf(ai.calls, 1)
    assert.equal(await statusOf(blocked.occurrence.id), 'sem_analise')
    const [call] = await AiCall.all()
    assert.equal(call.userId, ana.id)
    assert.equal(call.provider, 'fake')
    assert.equal(call.inputTokens, 1000)
    assert.equal(Number(call.costUsd), 0.004)
  })

  test('mandarim: a leitura é a do sentido (行 xíng, não háng)', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word(
      'zh',
      '行',
      [
        { gloss: 'row', reading: 'háng' },
        { gloss: 'to walk', reading: 'xíng' },
      ],
      ['háng', 'xíng']
    )
    // 1ª chamada: sentido xíng com a leitura háng (recusada); 2ª: certo
    const ai = useAi(
      new FakeAiProvider((_m, attempt) => ({
        sense_id: senses[1].id,
        reading: attempt === 1 ? 'háng' : 'xíng',
      }))
    )

    const body = '你说：行！'
    const textId = await paste(client, ana, 'zh', body)
    const marked = await mark(client, ana, textId, body, '行')
    await analyze(ana, textId)

    assert.lengthOf(ai.calls, 2)
    const panel = data(await client.get(`/occurrences/${marked.occurrence.id}`).loginAs(ana))
    assert.equal(panel.occurrence.status, 'resolvida')
    // no mandarim a definição é tradução: não vem no painel
    assert.isNull(panel.sense.gloss)
    assert.isTrue(panel.lexeme.hasTranslation)

    const reading = data(
      await client
        .post(`/cards/${panel.card.id}/reveal`)
        .json({ what: 'reading', occurrenceId: marked.occurrence.id })
        .loginAs(ana)
    )
    assert.deepEqual(reading.readings, [{ reading: 'xíng', isPrimary: true }])

    const translation = data(
      await client
        .post(`/cards/${panel.card.id}/reveal`)
        .json({ what: 'translation', occurrenceId: marked.occurrence.id })
        .loginAs(ana)
    )
    // o português do sentido (gerado e guardado) vem antes do inglês do dicionário
    assert.deepEqual(translation.translations, [
      { lang: 'pt', definition: 'pt(to walk)' },
      { lang: 'en', definition: 'to walk' },
    ])
    assert.deepInclude(translation.explanations, { lang: 'pt', text: 'explicação de 行' })
    assert.equal(translation.helpReveals, 2)
  })

  test('o usuário troca o sentido da IA: a explicação e a leitura daquele sentido saem', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word(
      'zh',
      '行',
      [
        { gloss: 'row', reading: 'háng' },
        { gloss: 'to walk', reading: 'xíng' },
      ],
      ['háng', 'xíng']
    )
    useAi(new FakeAiProvider(() => ({ sense_id: senses[1].id, reading: 'xíng' })))

    const body = '你说：行！'
    const textId = await paste(client, ana, 'zh', body)
    const marked = await mark(client, ana, textId, body, '行')
    await analyze(ana, textId)

    const chosen = await client
      .put(`/occurrences/${marked.occurrence.id}/sense`)
      .json({ senseId: senses[0].id })
      .loginAs(ana)
    chosen.assertStatus(200)

    const reveal = (what: 'reading' | 'translation') =>
      client
        .post(`/cards/${data(chosen).card.id}/reveal`)
        .json({ what, occurrenceId: marked.occurrence.id })
        .loginAs(ana)
    // bug visto nas capturas: ficava a leitura xíng e a explicação do outro sentido
    assert.deepEqual(data(await reveal('reading')).readings, [{ reading: 'háng', isPrimary: true }])
    const translation = data(await reveal('translation'))
    assert.deepEqual(translation.translations, [
      { lang: 'pt', definition: 'pt(row)' },
      { lang: 'en', definition: 'row' },
    ])
    assert.deepEqual(translation.explanations, [])
  })

  test('trecho maior sugerido pela IA só vale se o usuário aceitar', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    useAi(
      new FakeAiProvider(() => ({
        suggested_span: 'gave up',
        new_sense: { gloss_en: 'stop', gloss_pt: 'parar' },
      }))
    )

    const body = 'She gave up smoking.'
    const textId = await paste(client, ana, 'en', body)
    const marked = await mark(client, ana, textId, body, 'gave')
    await analyze(ana, textId)

    const panel = data(await client.get(`/occurrences/${marked.occurrence.id}`).loginAs(ana))
    assert.deepEqual(panel.analysis.suggestion, { start: 4, end: 11, text: 'gave up' })
    // nada mudou sozinho: a marca ainda é "gave"
    assert.equal(panel.occurrence.end - panel.occurrence.start, 4)

    const accepted = await client
      .post(`/occurrences/${marked.occurrence.id}/suggestion`)
      .loginAs(ana)
    accepted.assertStatus(200)
    assert.equal(data(accepted).lexeme.term, 'gave up')
    assert.equal(data(accepted).lexeme.kind, 'phrase')
    assert.isNull(await Occurrence.find(marked.occurrence.id))
  })

  test('Baralhos: um baralho por texto, com o sentido e as frases; arquivar', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word('en', 'like', [{ gloss: 'find enjoyable' }, { gloss: 'similar' }])
    useAi(
      new FakeAiProvider((m) => ({
        sense_id: /tea/.test(m.sentence) ? senses[0].id : senses[1].id,
      }))
    )

    const body = 'I like tea. It looks like rain.'
    const textId = await paste(client, ana, 'en', body)
    await mark(client, ana, textId, body, 'like', 0)
    await mark(client, ana, textId, body, 'like', 1)
    await analyze(ana, textId)

    const decks = data(await client.get('/decks').qs({ language: 'en' }).loginAs(ana))
    assert.lengthOf(decks, 1)
    assert.equal(decks[0].textId, textId)
    // na ordem em que aparecem no texto
    assert.deepEqual(
      decks[0].cards.map((card: any) => card.sense.gloss),
      ['find enjoyable', 'similar']
    )
    const enjoy = decks[0].cards.find((card: any) => card.sense.gloss === 'find enjoyable')
    assert.deepEqual(
      enjoy.occurrences.map((occurrence: any) => occurrence.sentence),
      ['I like tea.']
    )

    const archived = await client.post(`/cards/${enjoy.card.id}/archive`).loginAs(ana)
    archived.assertStatus(200)
    const after = data(await client.get('/decks').qs({ language: 'en' }).loginAs(ana))
    assert.isTrue(after[0].cards.find((card: any) => card.card.id === enjoy.card.id).card.archived)
    assert.notInclude(await queueSenseCardIds(client, ana), enjoy.card.id)
  })

  test('isolamento: B não vê nem altera as marcas, os cards e os sentidos criados pela IA para A', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    // palavra sem sentido no dicionário: a IA cria um sentido para quem marcou
    await word('en', 'vibe', [])
    const ai = useAi(new FakeAiProvider())

    const body = 'Good vibe here.'
    const anaText = await paste(client, ana, 'en', body)
    const anaMark = await mark(client, ana, anaText, body, 'vibe')
    await analyze(ana, anaText)
    const anaSense = await Sense.query().where('owner_user_id', ana.id).firstOrFail()
    assert.equal(anaSense.source, 'ia')
    assert.equal(anaSense.glossEn, 'sense of vibe')

    // B não acha a marca nem o card de A
    for (const response of [
      await client.get(`/occurrences/${anaMark.occurrence.id}`).loginAs(bia),
      await client.delete(`/occurrences/${anaMark.occurrence.id}`).loginAs(bia),
      await client.get(`/occurrences/${anaMark.occurrence.id}/senses`).loginAs(bia),
      await client
        .put(`/occurrences/${anaMark.occurrence.id}/sense`)
        .json({ senseId: anaSense.id })
        .loginAs(bia),
      await client.post(`/occurrences/${anaMark.occurrence.id}/suggestion`).loginAs(bia),
      await client.post(`/cards/${anaMark.card.id}/archive`).loginAs(bia),
    ]) {
      response.assertStatus(404)
    }

    // a mesma palavra no texto de B: o sentido criado para A não aparece nem serve
    const biaText = await paste(client, bia, 'en', body)
    const biaMark = await mark(client, bia, biaText, body, 'vibe')
    await analyze(bia, biaText)
    assert.deepEqual(ai.calls.at(-1)!.marks[0].candidate_senses, [])

    const biaChoices = data(
      await client.get(`/occurrences/${biaMark.occurrence.id}/senses`).loginAs(bia)
    )
    assert.notInclude(
      biaChoices.map((choice: any) => choice.id),
      anaSense.id
    )
    const steal = await client
      .put(`/occurrences/${biaMark.occurrence.id}/sense`)
      .json({ senseId: anaSense.id })
      .loginAs(bia)
    steal.assertStatus(422)

    // os baralhos de cada um só têm o que é dele
    const biaDecks = data(await client.get('/decks').qs({ language: 'en' }).loginAs(bia))
    assert.deepEqual(
      biaDecks.map((deck: any) => deck.textId),
      [biaText]
    )
    assert.isNotNull(await Occurrence.find(anaMark.occurrence.id))
  })

  test('tudo exige login', async ({ client }) => {
    for (const response of [
      await client.get('/occurrences/1'),
      await client.delete('/occurrences/1'),
      await client.get('/occurrences/1/senses'),
      await client.put('/occurrences/1/sense').json({ senseId: 1 }),
      await client.post('/occurrences/1/suggestion'),
      await client.get('/decks').qs({ language: 'en' }),
      await client.post('/cards/1/archive'),
    ]) {
      response.assertStatus(401)
    }
  })
})

test.group('Sentidos: sem trocar classes do container', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('com o provedor de verdade e sem chave: marca sem análise, sem chamar ninguém, sem 500', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await word('en', 'like', [{ gloss: 'find enjoyable' }])

    const body = 'I like it.'
    const textId = await paste(client, ana, 'en', body)
    const marked = await mark(client, ana, textId, body, 'like')

    assert.equal(marked.occurrence.status, 'sem_analise')
    const summary = await analyze(ana, textId)
    assert.equal(summary.calls, 0)
    const panel = await client.get(`/occurrences/${marked.occurrence.id}`).loginAs(ana)
    panel.assertStatus(200)
    const decks = await client.get('/decks').qs({ language: 'en' }).loginAs(ana)
    decks.assertStatus(200)
    assert.lengthOf(await AiCall.all(), 0)
  })
})
