import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import type { LanguageCode, ReviewItem } from '@prosa/shared'
import AiCall from '#models/ai_call'
import Card from '#models/card'
import Exercise from '#models/exercise'
import Lexeme from '#models/lexeme'
import Sense from '#models/sense'
import type User from '#models/user'
import Ai from '#services/ai/ai'
import FakeAiProvider from '#tests/fakes/fake_ai_provider'
import { createUser } from '#tests/helpers'

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

const BODY = 'Reluctant at first, the team agreed. Then they were reluctant again.'

async function paste(client: ApiClient, user: User, language: LanguageCode, body: string) {
  const response = await client
    .post('/sources')
    .json({ language, title: 'Notas da semana', kind: 'texto', body })
    .loginAs(user)
  response.assertStatus(201)
  return data(response).textId as number
}

/** Marca a primeira ocorrência de `term` e devolve o id do card. */
async function mark(client: ApiClient, user: User, textId: number, body: string, term: string) {
  const at = body.indexOf(term)
  const response = await client
    .post(`/texts/${textId}/marks`)
    .json({ charStart: at, charEnd: at + term.length })
    .loginAs(user)
  response.assertStatus(201)
  return data(response).card.id as number
}

async function setStep(cardId: number, step: number, reps = 0) {
  await Card.query().where('id', cardId).update({ step, reps })
}

async function exercises(client: ApiClient, user: User, cardIds: number[]) {
  const response = await client.post('/review/exercises').json({ cardIds }).loginAs(user)
  response.assertStatus(200)
  return data(response).exercises as { cardId: number; exercise: any }[]
}

function useAi(provider = new FakeAiProvider()) {
  app.container.swap(Ai, () => Ai.with(provider))
  return provider
}

test.group('Revisão: a fila pronta para a tela', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => app.container.restoreAll())

  test('traz a frase de origem com a palavra, o baralho, o sentido e os intervalos', async ({
    client,
    assert,
  }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const cardId = await mark(client, ana, textId, BODY, 'Reluctant')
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
    card.senseId = sense.id
    await card.save()

    const response = await client.get('/review').qs({ language: 'en' }).loginAs(ana)
    response.assertStatus(200)
    const [item] = data(response).items as ReviewItem[]

    assert.equal(item.reason, 'new')
    assert.equal(item.card.id, cardId)
    assert.deepEqual(item.sentence, {
      text: 'Reluctant at first, the team agreed.',
      start: 0,
      end: 9,
    })
    assert.equal(item.deck, 'Notas da semana')
    // no idioma da palavra, a definição aparece; a tradução não
    assert.deepEqual(item.sense, {
      id: sense.id,
      partOfSpeech: 'adj',
      gloss: 'unwilling and hesitant',
      isOwn: true,
    })
    assert.isBelow(item.intervals.nao_lembrei, item.intervals.travei)
    assert.isBelow(item.intervals.travei, item.intervals.limpo)
  })

  test('usuário B não enxerga a fila nem os exercícios de A', async ({ client, assert }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const cardId = await mark(client, ana, textId, BODY, 'Reluctant')
    await setStep(cardId, 3)

    const queue = await client.get('/review').qs({ language: 'en' }).loginAs(bia)
    assert.deepEqual(data(queue).items, [])
    assert.deepEqual(await exercises(client, bia, [cardId]), [])
    assert.equal(
      await Exercise.query()
        .count('* as total')
        .then(([row]) => row.$extras.total),
      0
    )

    const answer = await client
      .post(`/cards/${cardId}/answer`)
      .json({ answer: 'limpo' })
      .loginAs(bia)
    answer.assertStatus(404)
  })

  test('pede login e o idioma', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    const anonymous = await client.get('/review').qs({ language: 'en' })
    anonymous.assertStatus(401)
    const unknown = await client.get('/review?language=pt').loginAs(ana)
    unknown.assertStatus(422)
    const empty = await client.post('/review/exercises').json({ cardIds: [] }).loginAs(ana)
    empty.assertStatus(422)
  })
})

test.group('Revisão: o exercício de cada card', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.teardown(() => app.container.restoreAll())

  test('o degrau 1 traduz de volta a frase de origem; o 5 é livre, sem IA', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const first = await mark(client, ana, textId, BODY, 'Reluctant')
    const free = await mark(client, ana, textId, BODY, 'agreed')
    await setStep(free, 5)

    const result = await exercises(client, ana, [first, free])

    assert.deepEqual(
      result.map((item) => [item.cardId, item.exercise.kind]),
      [
        [first, 'traducao'],
        [free, 'livre'],
      ]
    )
    assert.include(result[0].exercise, {
      source: 'ia',
      instruction: 'Escreva em inglês',
      prompt: 'tradução de: Reluctant at first, the team agreed.',
      reference: 'Reluctant at first, the team agreed.',
    })
    // só o degrau 1 foi à IA
    assert.lengthOf(ai.exerciseCalls, 1)
    assert.deepEqual(
      ai.exerciseCalls[0].items.map((item) => item.kind),
      ['traducao_origem']
    )
  })

  test('o degrau 4 pede duas mudanças juntas', async ({ client, assert }) => {
    useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const cardId = await mark(client, ana, textId, BODY, 'Reluctant')
    await setStep(cardId, 4)

    const [{ exercise }] = await exercises(client, ana, [cardId])

    assert.include(exercise, {
      kind: 'transformacao',
      instruction: 'Reescreva no NEGATIVO e no PASSADO',
      prompt: 'We are Reluctant today.',
      reference: 'We were not Reluctant yesterday.',
    })
  })

  test('a IA escreve a frase nova; o exercício fica guardado até a resposta', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const cardId = await mark(client, ana, textId, BODY, 'Reluctant')
    await setStep(cardId, 3)

    const [{ exercise }] = await exercises(client, ana, [cardId])
    assert.include(exercise, {
      kind: 'transformacao',
      source: 'ia',
      instruction: 'Reescreva no NEGATIVO',
      prompt: 'We are Reluctant today.',
      reference: 'We are not Reluctant today.',
    })
    assert.lengthOf(ai.exerciseCalls, 1)
    // a IA recebe a palavra como está na frase e a frase de origem, para não repetir
    assert.deepEqual(ai.exerciseCalls[0].items[0], {
      item_id: `c${cardId}`,
      kind: 'transformacao',
      term: 'Reluctant',
      sense_en: null,
      sense_pt: null,
      source_sentence: 'Reluctant at first, the team agreed.',
    })

    // pedir de novo devolve o mesmo, sem gastar outra chamada
    const [again] = await exercises(client, ana, [cardId])
    assert.equal(again.exercise.id, exercise.id)
    assert.lengthOf(ai.exerciseCalls, 1)

    // a resposta gasta o exercício; no mesmo degrau, vem outro
    const answer = await client
      .post(`/cards/${cardId}/answer`)
      .json({ answer: 'travei', typed: 'We are not reluctant today' })
      .loginAs(ana)
    answer.assertStatus(200)
    const used = await Exercise.findOrFail(exercise.id)
    assert.isNotNull(used.usedAt)

    const [next] = await exercises(client, ana, [cardId])
    assert.notEqual(next.exercise.id, exercise.id)
    assert.lengthOf(ai.exerciseCalls, 2)

    const call = await AiCall.query().where('purpose', 'exercicios').firstOrFail()
    assert.include(call.serialize(), { status: 'ok', keyOwner: 'app', items: 1, textId: null })
  })

  test('frase recusada é pedida de novo; recusada outra vez, cai na frase de origem', async ({
    client,
    assert,
  }) => {
    const ai = useAi()
    ai.exercise = () => ({ sentence: 'A sentence without the word.', translation_pt: 'Uma frase.' })
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'en', BODY)
    const cardId = await mark(client, ana, textId, BODY, 'Reluctant')
    await setStep(cardId, 4)

    const [{ exercise }] = await exercises(client, ana, [cardId])

    assert.lengthOf(ai.exerciseCalls, 2)
    // sem gabarito: reescrever a frase de origem com duas mudanças
    assert.include(exercise, {
      id: null,
      kind: 'transformacao',
      source: 'origem',
      instruction: 'Reescreva a frase no PASSADO e como PERGUNTA',
      prompt: 'Reluctant at first, the team agreed.',
      reference: null,
    })
    assert.equal(
      await Exercise.query()
        .count('* as total')
        .then(([row]) => row.$extras.total),
      0
    )
  })

  test('sem crédito na chave do usuário, passa para a do app', async ({ client, assert }) => {
    const ai = useAi()
    ai.fail = (apiKey) => (apiKey === 'chave-da-ana' ? 'sem_credito' : null)
    const ana = await createUser('ana@prosa.test')
    await client.put('/ai/keys/fake').json({ apiKey: 'chave-da-ana' }).loginAs(ana)
    const textId = await paste(client, ana, 'en', BODY)
    const cardId = await mark(client, ana, textId, BODY, 'Reluctant')
    await setStep(cardId, 2)

    const [{ exercise }] = await exercises(client, ana, [cardId])

    assert.deepEqual(
      ai.exerciseCalls.map((call) => call.apiKey),
      ['chave-da-ana', 'chave-do-app']
    )
    assert.include(exercise, {
      kind: 'traducao',
      instruction: 'Escreva em inglês',
      prompt: 'Nós estamos Reluctant hoje.',
    })
  })

  // Sem trocar a IA do container: as chaves do .env.test estão vazias, então
  // nada é chamado e a revisão segue com a frase de origem.
  test('sem IA nenhuma, a revisão não trava (ditado no mandarim)', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const body = '上午在公司开会。下午有点儿累。'
    const textId = await paste(client, ana, 'zh', body)
    const meeting = await mark(client, ana, textId, body, '开会')
    const tired = await mark(client, ana, textId, body, '累')
    await setStep(meeting, 2)
    await setStep(tired, 3)

    const result = await exercises(client, ana, [meeting, tired])

    assert.include(result[0].exercise, {
      kind: 'ditado',
      audio: '上午在公司开会。',
      reference: '上午在公司开会。',
    })
    assert.include(result[1].exercise, {
      kind: 'transformacao',
      instruction: 'Reescreva a frase no PASSADO',
      prompt: '下午有点儿累。',
      reference: null,
    })
    const lexeme = await Lexeme.findByOrFail('term', '累')
    assert.equal(lexeme.language, 'zh')
  })
})
