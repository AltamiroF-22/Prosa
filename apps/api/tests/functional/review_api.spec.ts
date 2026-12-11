import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import { SENTENCE_CHANGES, type LanguageCode, type ReviewItem } from '@prosa/shared'
import AiCall from '#models/ai_call'
import Attempt from '#models/attempt'
import Card from '#models/card'
import Note from '#models/note'
import ReviewCard from '#models/review_card'
import Sense from '#models/sense'
import type User from '#models/user'
import Ai from '#services/ai/ai'
import CardGenerationService from '#services/ai/card_generation_service'
import SenseAnalysisService from '#services/ai/sense_analysis_service'
import Clock, { FixedClock } from '#services/clock'
import FakeAiProvider, { simpleCards, type FakeNoteItem } from '#tests/fakes/fake_ai_provider'
import { createUser } from '#tests/helpers'

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

const NOON = new Date('2026-03-10T15:00:00Z')
const BODY = 'Reluctant at first, the team agreed. Then they were reluctant again.'
const FIRST = 'Reluctant at first, the team agreed.'

async function paste(client: ApiClient, user: User, language: LanguageCode, body: string) {
  const response = await client
    .post('/sources')
    .json({ language, title: 'Notas da semana', kind: 'texto', body })
    .loginAs(user)
  response.assertStatus(201)
  return data(response).textId as number
}

/** Marca a primeira ocorrência de `term` (a partir de `from`) e devolve a marca. */
async function mark(
  client: ApiClient,
  user: User,
  textId: number,
  body: string,
  term: string,
  from = 0
) {
  const at = body.indexOf(term, from)
  const response = await client
    .post(`/texts/${textId}/marks`)
    .json({ charStart: at, charEnd: at + term.length })
    .loginAs(user)
  response.assertStatus(201)
  return { occurrenceId: data(response).occurrence.id as number, cardId: data(response).card.id }
}

function useAi(provider = new FakeAiProvider()) {
  app.container.swap(Ai, () => Ai.with(provider))
  return provider
}

/** A fila de análise e a de cards ficam desligadas nos testes: roda as duas na mão. */
async function analyze(user: User, textId: number) {
  const senses = await app.container.make(SenseAnalysisService)
  await senses.analyzeText(user, textId)
  const cards = await app.container.make(CardGenerationService)
  return cards.generatePending(user)
}

async function queue(client: ApiClient, user: User, language: LanguageCode = 'en') {
  const response = await client.get('/review').qs({ language }).loginAs(user)
  response.assertStatus(200)
  return data(response).items as ReviewItem[]
}

async function answer(client: ApiClient, user: User, cardId: number, body: object) {
  return client.post(`/review/cards/${cardId}/answer`).json(body).loginAs(user)
}

/** Os cards da nota, como [tipo, mudança]. */
async function kinds(noteId: number) {
  const cards = await ReviewCard.query().where('note_id', noteId).orderBy('position')
  return cards.map((card) => [card.kind, card.change])
}

test.group('Cards da frase: como nascem', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restoreAll()
  })

  test('o sentido definido vira uma nota; a IA escreve a tradução e as mudanças que cabem', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const { cardId } = await mark(client, ana, textId, BODY, 'Reluctant')

    const summary = await analyze(ana, textId)

    assert.deepEqual(summary, { ready: 1, failed: 0, calls: 1 })
    const note = await Note.query().where('card_id', cardId).firstOrFail()
    assert.include(note.serialize(), {
      sentence: FIRST,
      term: 'Reluctant',
      status: 'pronta',
      translationPt: `tradução de: ${FIRST}`,
    })
    // a IA recebe a palavra como está na frase, o sentido e as mudanças do idioma
    assert.lengthOf(ai.cardCalls, 1)
    assert.deepEqual(ai.cardCalls[0].items[0], {
      item_id: `n${note.id}`,
      term: 'Reluctant',
      sense_en: 'sense of Reluctant',
      sense_pt: 'sentido novo',
      sentence: FIRST,
      changes: [...SENTENCE_CHANGES],
    } satisfies FakeNoteItem)

    const cards = await ReviewCard.query().where('note_id', note.id).orderBy('position')
    assert.deepEqual(
      cards.map((card) => [card.kind, card.change, card.instruction, card.prompt, card.reference]),
      [
        ['traduzir', null, 'Traduza para o inglês', `tradução de: ${FIRST}`, FIRST],
        [
          'mudanca',
          'negativa',
          'Passe para a negativa',
          FIRST,
          'It is not true that Reluctant at first, the team agreed.',
        ],
        [
          'mudanca',
          'pergunta',
          'Passe para pergunta',
          FIRST,
          'Is it true that Reluctant at first, the team agreed?',
        ],
        [
          'criar',
          null,
          'Escreva uma frase sua com a palavra, neste sentido',
          'reluctant — sentido novo',
          null,
        ],
      ]
    )
    // todos nascem novos, cada um com o próprio FSRS
    assert.isTrue(cards.every((card) => card.state === 0 && card.reps === 0))

    const call = await AiCall.query().where('purpose', 'cards').firstOrFail()
    assert.include(call.serialize(), { status: 'ok', keyOwner: 'app', items: 1, textId: null })
  })

  test('a palavra pode vir flexionada (go → went); mudança sem a palavra ou repetida fica de fora', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    ai.cards = (item) => ({
      translation_pt: 'Nós fomos para casa.',
      changes: [
        { change: 'passado', reference: 'We went home.', term_in_reference: 'went', detail: null },
        {
          change: 'outro_sujeito',
          reference: 'She goes home.',
          term_in_reference: 'goes',
          detail: 'she',
        },
        { change: 'negativa', reference: 'We stay home.', term_in_reference: 'go', detail: null },
        { change: 'pergunta', reference: 'Do we go home?', term_in_reference: 'go', detail: null },
        { change: 'pergunta', reference: 'Go we home?', term_in_reference: 'go', detail: null },
        { change: 'futuro', reference: item.sentence, term_in_reference: 'go', detail: null },
      ],
    })
    const ana = await createUser('ana@prosa.test')
    const body = 'We go home.'
    const textId = await paste(client, ana, 'en', body)
    const { cardId } = await mark(client, ana, textId, body, 'go')

    await analyze(ana, textId)

    const note = await Note.query().where('card_id', cardId).firstOrFail()
    const cards = await ReviewCard.query().where('note_id', note.id).orderBy('position')
    assert.deepEqual(
      cards.map((card) => [card.change ?? card.kind, card.instruction, card.reference]),
      [
        ['traduzir', 'Traduza para o inglês', 'We go home.'],
        ['passado', 'Passe para o passado', 'We went home.'],
        ['outro_sujeito', 'Troque o sujeito por “she”', 'She goes home.'],
        ['criar', 'Escreva uma frase sua com a palavra, neste sentido', null],
      ]
    )
  })

  test('tradução recusada é pedida de novo; recusada outra vez, a nota fica sem IA, só com o criar', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    ai.cards = (item) => ({ translation_pt: item.sentence, changes: [] })
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const { cardId } = await mark(client, ana, textId, BODY, 'Reluctant')

    const summary = await analyze(ana, textId)

    assert.lengthOf(ai.cardCalls, 2)
    assert.deepEqual(summary, { ready: 0, failed: 1, calls: 2 })
    const note = await Note.query().where('card_id', cardId).firstOrFail()
    assert.equal(note.status, 'sem_ia')
    assert.equal(note.generationAttempts, 1)
    assert.deepEqual(await kinds(note.id), [['criar', null]])
  })

  test('sem crédito na chave do usuário, passa para a do app', async ({ client, assert }) => {
    const ai = useAi()
    ai.fail = (apiKey) => (apiKey === 'chave-da-ana' ? 'sem_credito' : null)
    const ana = await createUser('ana@prosa.test')
    await client.put('/ai/keys/fake').json({ apiKey: 'chave-da-ana' }).loginAs(ana)
    const textId = await paste(client, ana, 'en', BODY)
    await mark(client, ana, textId, BODY, 'Reluctant')

    await analyze(ana, textId)

    assert.deepEqual(
      ai.cardCalls.map((call) => call.apiKey),
      ['chave-da-ana', 'chave-do-app']
    )
    const note = await Note.query().firstOrFail()
    assert.equal(note.status, 'pronta')
  })

  test('mandarim: a frase só vira traduzir e criar (as mudanças ficam para depois)', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const body = '上午在公司开会。下午有点儿累。'
    const textId = await paste(client, ana, 'zh', body)
    const { cardId } = await mark(client, ana, textId, body, '开会')

    await analyze(ana, textId)

    assert.deepEqual(ai.cardCalls[0].items[0].changes, [])
    const note = await Note.query().where('card_id', cardId).firstOrFail()
    assert.deepEqual(await kinds(note.id), [
      ['traduzir', null],
      ['criar', null],
    ])
    const [translate] = await ReviewCard.query().where('note_id', note.id).orderBy('position')
    assert.equal(translate.instruction, 'Traduza para o chinês')
  })

  // Sem trocar a IA do container: as chaves do .env.test estão vazias, então
  // nada é chamado. A pessoa escolhe o sentido à mão e a frase nasce com o criar.
  test('sem IA nenhuma: a nota nasce sem IA, com o card de criar, e entra na fila', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const { occurrenceId, cardId } = await mark(client, ana, textId, BODY, 'Reluctant')
    const card = await Card.findOrFail(cardId)
    const sense = await Sense.create({
      lexemeId: card.lexemeId,
      language: 'en',
      reading: null,
      partOfSpeech: 'adj',
      glossEn: 'unwilling and hesitant',
      glossPt: 'relutante',
      source: 'ia',
      sourceRef: null,
      position: 0,
      ownerUserId: ana.id,
    })

    // marcar sem sentido não põe nada na revisão
    assert.lengthOf(await queue(client, ana), 0)

    const chosen = await client
      .put(`/occurrences/${occurrenceId}/sense`)
      .json({ senseId: sense.id })
      .loginAs(ana)
    chosen.assertStatus(200)

    const note = await Note.query().where('card_id', cardId).firstOrFail()
    assert.equal(note.status, 'sem_ia')
    const items = await queue(client, ana)
    assert.deepEqual(
      items.map((item) => [item.card.kind, item.exercise.prompt]),
      [['criar', 'reluctant — relutante']]
    )
  })
})

test.group('Revisão: a fila dos cards da frase', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restoreAll()
  })

  test('cada card traz o enunciado, a referência, a frase com a palavra, o baralho e os intervalos', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const { cardId } = await mark(client, ana, textId, BODY, 'Reluctant')
    await analyze(ana, textId)

    const items = await queue(client, ana)

    // a frase tem quatro cards, mas os irmãos não vêm juntos: hoje, o traduzir
    const [note] = await Note.query().where('card_id', cardId)
    assert.lengthOf(await kinds(note.id), 4)
    assert.deepEqual(
      items.map((item) => [item.reason, item.card.kind, item.card.change]),
      [['new', 'traduzir', null]]
    )
    const [translate] = items
    assert.equal(translate.senseCardId, cardId)
    assert.deepEqual(translate.exercise, {
      instruction: 'Traduza para o inglês',
      prompt: `tradução de: ${FIRST}`,
      reference: FIRST,
      hints: [
        { kind: 'gramatica', text: 'a frase começa pelo adjetivo' },
        { kind: 'comeco', text: 'Reluctant a…' },
      ],
    })
    assert.deepEqual(translate.sentence, { text: FIRST, start: 0, end: 9 })
    assert.equal(translate.deck, 'Notas da semana')
    assert.include(translate.sense!, { gloss: 'sense of Reluctant', isOwn: true })
    assert.isBelow(translate.intervals.nao_lembrei, translate.intervals.travei)
    assert.isBelow(translate.intervals.travei, translate.intervals.limpo)
  })

  test('errar a negativa faz só a negativa voltar mais cedo', async ({ client, assert }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    await mark(client, ana, textId, BODY, 'Reluctant')
    await analyze(ana, textId)
    const items = await queue(client, ana)
    const translate = items.find((item) => item.card.kind === 'traduzir')!
    // a negativa é irmã do traduzir: não está na fila de hoje, mas responde
    const negative = { card: await ReviewCard.findByOrFail('change', 'negativa') }

    const clean = await answer(client, ana, translate.card.id, {
      answer: 'limpo',
      typed: FIRST,
    })
    const forgot = await answer(client, ana, negative.card.id, {
      answer: 'nao_lembrei',
      typed: 'Reluctant not at first',
    })
    clean.assertStatus(200)
    forgot.assertStatus(200)

    // cada card com a própria data: a negativa volta em minutos, a tradução depois
    const translateDue = new Date(data(clean).card.due).getTime()
    const negativeDue = new Date(data(forgot).card.due).getTime()
    assert.isBelow(negativeDue, translateDue)
    assert.include(data(forgot).attempt, { answer: 'nao_lembrei', stateBefore: 0 })

    // a negativa volta ainda hoje; a tradução, não
    const after = await queue(client, ana)
    const reasons = new Map(after.map((item) => [item.card.id, item.reason]))
    assert.equal(reasons.get(negative.card.id), 'later')
    assert.isFalse(reasons.has(translate.card.id))
  })

  test('limpo com ajuda conta como travei e fica registrado no card da frase', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    await mark(client, ana, textId, BODY, 'Reluctant')
    await analyze(ana, textId)
    const [item] = await queue(client, ana)

    const response = await answer(client, ana, item.card.id, {
      answer: 'limpo',
      helpUsed: true,
      elapsedMs: 4200,
      suggestedAnswer: 'travei',
    })

    response.assertStatus(200)
    // a sugestão da correção fica só como registro, ao lado da escolhida
    assert.include(data(response).attempt, {
      answer: 'limpo',
      suggestedAnswer: 'travei',
      helpUsed: true,
      elapsedMs: 4200,
    })
    assert.equal(data(response).card.helpReveals, 1)
    // o intervalo de um travei
    const due = new Date(data(response).card.due).getTime() - NOON.getTime()
    const travei = item.intervals.travei * 60_000
    assert.approximately(due, travei, 60_000)
  })

  test('as dicas vêm com o card, sem chamar a IA, e a pista que entrega a palavra sai', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    ai.cards = (item) => ({
      ...simpleCards(item),
      // no traduzir, a palavra do card é a última dica: a pista não pode trazê-la
      translation_hint: 'reluctant quer dizer relutante',
    })
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    await mark(client, ana, textId, BODY, 'Reluctant')
    await analyze(ana, textId)
    const calls = ai.cardCalls.length

    const items = await queue(client, ana)

    // o começo já mostra a palavra: a dica dela não vem
    assert.deepEqual(items[0].exercise.hints, [{ kind: 'comeco', text: 'Reluctant a…' }])
    // a pista nasce com o card, junto com a referência
    const negative = await ReviewCard.query().where('change', 'negativa').firstOrFail()
    assert.include(negative.serialize(), {
      grammarHint: 'a negativa aqui usa not',
      termInReference: 'Reluctant',
    })
    // montar a fila não chamou a IA
    assert.equal(ai.cardCalls.length, calls)
  })

  test('a tentativa guarda até que dica a pessoa foi, e a dica conta como ajuda', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    await mark(client, ana, textId, BODY, 'Reluctant')
    await analyze(ana, textId)
    const [item] = await queue(client, ana)

    // a dica de outra pessoa não chega ao card dela
    const intruder = await answer(client, bia, item.card.id, { answer: 'limpo', hintsUsed: 1 })
    intruder.assertStatus(404)
    const tooMany = await answer(client, ana, item.card.id, { answer: 'limpo', hintsUsed: 4 })
    tooMany.assertStatus(422)

    const response = await answer(client, ana, item.card.id, { answer: 'limpo', hintsUsed: 2 })

    response.assertStatus(200)
    assert.include(data(response).attempt, { answer: 'limpo', hintsUsed: 2, helpUsed: true })
    assert.equal(data(response).card.helpReveals, 1)
    const attempt = await Attempt.query().where('review_card_id', item.card.id).firstOrFail()
    assert.equal(attempt.hintsUsed, 2)
    // limpo com dica vale travei
    const due = new Date(data(response).card.due).getTime() - NOON.getTime()
    assert.approximately(due, item.intervals.travei * 60_000, 60_000)
  })

  test('a resposta falada guarda a transcrição e conta igual à escrita', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    await mark(client, ana, textId, BODY, 'Reluctant')
    await analyze(ana, textId)
    const [item] = await queue(client, ana)

    const intruder = await answer(client, bia, item.card.id, { answer: 'limpo', spoken: true })
    intruder.assertStatus(404)

    const response = await answer(client, ana, item.card.id, {
      answer: 'limpo',
      typed: 'she was reluctant to go',
      spoken: true,
    })

    response.assertStatus(200)
    assert.include(data(response).attempt, {
      typed: 'she was reluctant to go',
      spoken: true,
      helpUsed: false,
    })
    const attempt = await Attempt.query().where('review_card_id', item.card.id).firstOrFail()
    assert.isTrue(attempt.spoken)
    // falar não muda a data: limpo falado é limpo
    const due = new Date(data(response).card.due).getTime() - NOON.getTime()
    assert.approximately(due, item.intervals.limpo * 60_000, 60_000)
  })

  test('a mesma frase no mesmo sentido é a mesma nota; outra frase é outra nota', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const other = await paste(client, ana, 'en', BODY)
    await mark(client, ana, textId, BODY, 'Reluctant')
    await mark(client, ana, other, BODY, 'Reluctant')
    await mark(client, ana, textId, BODY, 'reluctant', 10)
    await analyze(ana, textId)
    await analyze(ana, other)

    const notes = await Note.query().orderBy('id')
    assert.deepEqual(
      notes.map((note) => note.sentence),
      [FIRST, 'Then they were reluctant again.']
    )
    assert.lengthOf(new Set(notes.map((note) => note.cardId)), 1)
  })

  test('desmarcar: sem revisão a nota sai; com revisão é arquivada e sai da fila', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const first = await mark(client, ana, textId, BODY, 'Reluctant')
    const second = await mark(client, ana, textId, BODY, 'reluctant', 10)
    await analyze(ana, textId)
    const [firstNote, secondNote] = await Note.query().orderBy('id')
    const reviewed = await ReviewCard.query().where('note_id', secondNote.id).firstOrFail()
    await answer(client, ana, reviewed.id, { answer: 'limpo' })

    await client.delete(`/occurrences/${first.occurrenceId}`).loginAs(ana)
    await client.delete(`/occurrences/${second.occurrenceId}`).loginAs(ana)

    assert.isNull(await Note.find(firstNote.id))
    await secondNote.refresh()
    assert.isNotNull(secondNote.archivedAt)
    assert.lengthOf(await queue(client, ana), 0)
    // o histórico fica
    assert.lengthOf(await Attempt.all(), 1)
  })

  test('"não é esse": a nota do sentido antigo sai, e a frase vira nota do novo', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const { occurrenceId } = await mark(client, ana, textId, BODY, 'Reluctant')
    await analyze(ana, textId)
    const before = await Note.query().firstOrFail()
    const card = await Card.findOrFail(before.cardId)
    const other = await Sense.create({
      lexemeId: card.lexemeId,
      language: 'en',
      reading: null,
      partOfSpeech: 'adj',
      glossEn: 'slow to act',
      glossPt: 'lento',
      source: 'ia',
      sourceRef: null,
      position: 1,
      ownerUserId: ana.id,
    })

    const chosen = await client
      .put(`/occurrences/${occurrenceId}/sense`)
      .json({ senseId: other.id })
      .loginAs(ana)
    chosen.assertStatus(200)

    assert.isNull(await Note.find(before.id))
    const after = await Note.query().firstOrFail()
    assert.notEqual(after.cardId, before.cardId)
    assert.equal(after.status, 'gerando')
  })

  test('isolamento: B não vê a fila de A nem responde os cards dela (404)', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    await mark(client, ana, textId, BODY, 'Reluctant')
    await analyze(ana, textId)
    const [item] = await queue(client, ana)

    assert.lengthOf(await queue(client, bia), 0)
    const response = await answer(client, bia, item.card.id, { answer: 'limpo' })
    response.assertStatus(404)
    const card = await ReviewCard.findOrFail(item.card.id)
    assert.equal(card.reps, 0)
    assert.lengthOf(await Attempt.all(), 0)
    // a geração dos cards de B não toca nas notas de A
    const summary = await app.container.make(CardGenerationService)
    assert.deepEqual(await summary.generatePending(bia), { ready: 0, failed: 0, calls: 0 })
  })

  test('pede login, o idioma e uma resposta válida', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    const anonymous = await client.get('/review').qs({ language: 'en' })
    anonymous.assertStatus(401)
    const unknown = await client.get('/review?language=pt').loginAs(ana)
    unknown.assertStatus(422)
    const noLogin = await client.post('/review/cards/1/answer').json({ answer: 'limpo' })
    noLogin.assertStatus(401)
    const invalid = await answer(client, ana, 1, { answer: 'talvez' })
    invalid.assertStatus(422)
    invalid.assertBodyContains({ errors: [{ field: 'answer' }] })
    const badSuggestion = await answer(client, ana, 1, {
      answer: 'limpo',
      suggestedAnswer: 'talvez',
    })
    badSuggestion.assertStatus(422)
    badSuggestion.assertBodyContains({ errors: [{ field: 'suggestedAnswer' }] })
  })
})
