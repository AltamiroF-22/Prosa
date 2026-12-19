import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import { SENTENCE_CHANGES, type LanguageCode, type ReviewItem } from '@prosa/shared'
import AiCall from '#models/ai_call'
import Attempt from '#models/attempt'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import LexemeReading from '#models/lexeme_reading'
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
        ['apresentar', null, 'Leia, ouça e copie a frase', FIRST, FIRST],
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
        ['apresentar', 'Leia, ouça e copie a frase', 'We go home.'],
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
    assert.deepEqual(await kinds(note.id), [
      ['apresentar', null],
      ['criar', null],
    ])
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
      ['apresentar', null],
      ['traduzir', null],
      ['criar', null],
    ])
    const translate = await ReviewCard.query()
      .where('note_id', note.id)
      .where('kind', 'traduzir')
      .firstOrFail()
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

    // a frase tem cinco cards, mas os irmãos não vêm juntos: hoje, o traduzir
    // (sem o andaime, o primeiro contato fica de fora)
    const [note] = await Note.query().where('card_id', cardId)
    assert.lengthOf(await kinds(note.id), 5)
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
    // a frase em português só vem no primeiro contato: aqui ela é o enunciado
    assert.isNull(translate.translation)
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
    const reviewed = await ReviewCard.query()
      .where('note_id', secondNote.id)
      .where('kind', 'traduzir')
      .firstOrFail()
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

test.group('Revisão: o primeiro contato com a frase (VUL-52)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restoreAll()
  })

  const TOMORROW = new Date('2026-03-11T15:00:00Z')

  async function beginner(client: ApiClient, user: User, body: object = {}) {
    const response = await client
      .patch('/language-settings/en')
      .json({ level: 'iniciante', ...body })
      .loginAs(user)
    response.assertStatus(200)
  }

  async function copy(client: ApiClient, user: User, cardId: number, body: object) {
    return client.post(`/review/cards/${cardId}/copy`).json(body).loginAs(user)
  }

  /** Uma frase pronta (com a IA) de Ana, iniciante. */
  async function ready(client: ApiClient) {
    useAi()
    const ana = await createUser('ana@prosa.test')
    await beginner(client, ana)
    const textId = await paste(client, ana, 'en', BODY)
    const { cardId } = await mark(client, ana, textId, BODY, 'Reluctant')
    await analyze(ana, textId)
    return { ana, textId, cardId }
  }

  test('no iniciante, a frase nova aparece primeiro inteira, com o som e o significado', async ({
    client,
    assert,
  }) => {
    const { ana, cardId } = await ready(client)

    const items = await queue(client, ana)

    assert.deepEqual(
      items.map((item) => [item.reason, item.card.kind]),
      [['new', 'apresentar']]
    )
    const [first] = items
    assert.equal(first.senseCardId, cardId)
    assert.deepEqual(first.exercise, {
      instruction: 'Leia, ouça e copie a frase',
      prompt: FIRST,
      reference: FIRST,
      hints: [],
    })
    assert.deepEqual(first.sentence, { text: FIRST, start: 0, end: 9 })
    assert.equal(first.translation, `tradução de: ${FIRST}`)
    // as palavras da frase, para tocar e ouvir só uma (a leitura fica escondida na tela)
    assert.deepEqual(
      first.words!.map((word) => FIRST.slice(word.start, word.end)),
      ['Reluctant', 'at', 'first', 'the', 'team', 'agreed']
    )
  })

  test('copiar não passa pelo FSRS: conta como começo da frase, e o traduzir fica para amanhã', async ({
    client,
    assert,
  }) => {
    const { ana } = await ready(client)
    const before = await client.get('/review').qs({ language: 'en' }).loginAs(ana)
    const [first] = data(before).items as ReviewItem[]
    assert.equal(data(before).newRemaining, 10)

    const response = await copy(client, ana, first.card.id, {
      typed: ' reluctant at first the team agreed ',
      elapsedMs: 9000,
    })

    response.assertStatus(204)
    const attempt = await Attempt.query().firstOrFail()
    assert.include(attempt.serialize(), {
      reviewCardId: first.card.id,
      answer: 'limpo',
      typed: 'reluctant at first the team agreed',
      spoken: false,
      helpUsed: false,
      elapsedMs: 9000,
    })
    const note = await Note.query().firstOrFail()
    assert.equal(note.startedAt!.toJSDate().getTime(), NOON.getTime())

    // hoje a frase já teve o dela; o limite de novas contou o começo
    const after = await client.get('/review').qs({ language: 'en' }).loginAs(ana)
    assert.lengthOf(data(after).items, 0)
    assert.equal(data(after).newRemaining, 9)

    // amanhã: o traduzir, como card novo; o primeiro contato não volta
    app.container.swap(Clock, () => new FixedClock(TOMORROW))
    const tomorrow = await queue(client, ana)
    assert.deepEqual(
      tomorrow.map((item) => [item.reason, item.card.kind]),
      [['new', 'traduzir']]
    )
    assert.isNull(tomorrow[0].translation)
  })

  test('mandarim: cada palavra da frase vem com o pinyin; pedir o pinyin conta como ajuda', async ({
    client,
    assert,
  }) => {
    useAi()
    for (const [term, reading] of [
      ['上午', 'shàng wǔ'],
      ['在', 'zài'],
      ['公司', 'gōng sī'],
      ['开会', 'kāi huì'],
    ]) {
      const lexeme = await Lexeme.create({
        language: 'zh',
        term,
        sense: '',
        kind: 'word',
        level: null,
        frequencyRank: null,
        ownerUserId: null,
      })
      await LexemeReading.create({ lexemeId: lexeme.id, language: 'zh', reading, isPrimary: true })
    }
    const ana = await createUser('ana@prosa.test')
    await client.patch('/language-settings/zh').json({ level: 'iniciante' }).loginAs(ana)
    const body = '上午在公司开会。'
    const textId = await paste(client, ana, 'zh', body)
    await mark(client, ana, textId, body, '开会')
    await analyze(ana, textId)

    const [first] = await queue(client, ana, 'zh')

    assert.equal(first.card.kind, 'apresentar')
    assert.deepEqual(
      first.words!.map((word) => [body.slice(word.start, word.end), word.reading]),
      [
        ['上午', 'shàng wǔ'],
        ['在', 'zài'],
        ['公司', 'gōng sī'],
        ['开会', 'kāi huì'],
      ]
    )

    const response = await copy(client, ana, first.card.id, {
      typed: '上午在公司开会',
      helpUsed: true,
    })
    response.assertStatus(204)
    const attempt = await Attempt.query().firstOrFail()
    assert.isTrue(attempt.helpUsed)
    const card = await ReviewCard.findOrFail(first.card.id)
    assert.equal(card.helpReveals, 1)
  })

  test('a régua é rígida: o que não bate com a frase não passa; repetir em voz alta vale', async ({
    client,
    assert,
  }) => {
    const { ana } = await ready(client)
    const [first] = await queue(client, ana)

    const wrong = await copy(client, ana, first.card.id, {
      typed: 'Reluctant at first, the team agree',
      spoken: true,
    })
    wrong.assertStatus(422)
    wrong.assertBodyContains({ errors: [{ field: 'typed', rule: 'matches' }] })
    assert.lengthOf(await Attempt.all(), 0)
    const note = await Note.query().firstOrFail()
    assert.isNull(note.startedAt)
    const still = await queue(client, ana)
    assert.deepEqual(
      still.map((item) => item.card.kind),
      ['apresentar']
    )

    const spoken = await copy(client, ana, first.card.id, { typed: FIRST, spoken: true })
    spoken.assertStatus(204)
    const attempt = await Attempt.query().firstOrFail()
    assert.include(attempt.serialize(), { answer: 'limpo', spoken: true })
    // de novo (duas abas): nada muda
    const again = await copy(client, ana, first.card.id, { typed: FIRST })
    again.assertStatus(204)
    assert.lengthOf(await Attempt.all(), 1)
  })

  test('no avançado (ou com o andaime desligado), a frase começa pelo traduzir, como antes', async ({
    client,
    assert,
  }) => {
    const { ana } = await ready(client)
    await beginner(client, ana, { scaffolds: { primeiro_contato: false } })

    const off = await queue(client, ana)
    assert.deepEqual(
      off.map((item) => item.card.kind),
      ['traduzir']
    )

    await client.patch('/language-settings/en').json({ level: 'avancado' }).loginAs(ana)
    const [translate] = await queue(client, ana)
    assert.equal(translate.card.kind, 'traduzir')

    // a frase começou sem ele: ligar o andaime depois não o traz de volta
    const answered = await answer(client, ana, translate.card.id, { answer: 'limpo' })
    answered.assertStatus(200)
    await beginner(client, ana)
    app.container.swap(Clock, () => new FixedClock(TOMORROW))
    const later = await queue(client, ana)
    assert.notInclude(
      later.map((item) => item.card.kind),
      'apresentar'
    )
  })

  test('o limite de novas conta frases: o primeiro contato é o começo', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    await beginner(client, ana, { newPerDay: 1 })
    const textId = await paste(client, ana, 'en', BODY)
    await mark(client, ana, textId, BODY, 'Reluctant')
    await mark(client, ana, textId, BODY, 'reluctant')
    await analyze(ana, textId)

    const items = await queue(client, ana)
    assert.deepEqual(
      items.map((item) => [item.card.kind, item.sentence.text]),
      [['apresentar', FIRST]]
    )

    await copy(client, ana, items[0].card.id, { typed: FIRST })
    assert.lengthOf(await queue(client, ana), 0)
  })

  test('cada coisa no seu lugar: a resposta do FSRS não vale para ele, nem copiar para os outros', async ({
    client,
    assert,
  }) => {
    const { ana } = await ready(client)
    const [first] = await queue(client, ana)
    const translate = await ReviewCard.query().where('kind', 'traduzir').firstOrFail()

    const answered = await answer(client, ana, first.card.id, { answer: 'limpo' })
    answered.assertStatus(422)
    const copied = await copy(client, ana, translate.id, { typed: FIRST })
    copied.assertStatus(422)
    const empty = await copy(client, ana, first.card.id, { typed: '   ' })
    empty.assertStatus(422)
    empty.assertBodyContains({ errors: [{ field: 'typed' }] })
    assert.lengthOf(await Attempt.all(), 0)
  })

  test('isolamento: B não copia a frase de A (404) e não vê o primeiro contato dela', async ({
    client,
    assert,
  }) => {
    const { ana } = await ready(client)
    const bia = await createUser('bia@prosa.test')
    await beginner(client, bia)
    const [first] = await queue(client, ana)

    assert.lengthOf(await queue(client, bia), 0)
    const response = await copy(client, bia, first.card.id, { typed: FIRST })
    response.assertStatus(404)
    assert.lengthOf(await Attempt.all(), 0)
    const note = await Note.query().firstOrFail()
    assert.isNull(note.startedAt)
    const anonymous = await client
      .post(`/review/cards/${first.card.id}/copy`)
      .json({ typed: FIRST })
    anonymous.assertStatus(401)
  })
})
