import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { ApiClient } from '@japa/api-client'
import type { LanguageCode } from '@prosa/shared'
import aiConfig from '#config/ai'
import AiCall from '#models/ai_call'
import Lexeme from '#models/lexeme'
import Sense from '#models/sense'
import type User from '#models/user'
import Ai from '#services/ai/ai'
import { AiError } from '#services/ai/ai_provider'
import SenseAnalysisService from '#services/ai/sense_analysis_service'
import Clock, { FixedClock } from '#services/clock'
import FakeAiProvider from '#tests/fakes/fake_ai_provider'
import { createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

/** Uma palavra do dicionário compartilhado com os sentidos dados (sem português). */
async function word(language: LanguageCode, term: string, glosses: string[]) {
  const lexeme = await Lexeme.create({
    language,
    term,
    sense: '',
    kind: 'word',
    level: null,
    frequencyRank: null,
    ownerUserId: null,
  })
  const senses: Sense[] = []
  for (const [position, gloss] of glosses.entries()) {
    senses.push(
      await Sense.create({
        lexemeId: lexeme.id,
        language,
        reading: null,
        partOfSpeech: null,
        glossEn: gloss,
        glossPt: null,
        source: language === 'zh' ? 'cc-cedict' : 'oewn',
        sourceRef: `${term}-${position}`,
        position,
        ownerUserId: null,
      })
    )
  }
  return { lexeme, senses }
}

/** Cola o texto, marca a palavra e deixa a IA falsa pôr no primeiro sentido. */
async function markAnalyzed(
  client: ApiClient,
  user: User,
  language: LanguageCode,
  body: string,
  term: string
) {
  const pasted = await client
    .post('/sources')
    .json({ language, title: 'Texto', kind: 'texto', body })
    .loginAs(user)
  pasted.assertStatus(201)
  const textId = data(pasted).textId as number
  const at = body.indexOf(term)
  const marked = await client
    .post(`/texts/${textId}/marks`)
    .json({ charStart: at, charEnd: at + term.length })
    .loginAs(user)
  marked.assertStatus(201)
  const service = await app.container.make(SenseAnalysisService)
  await service.analyzeText(user, textId)
  const mark = data(marked)
  return { cardId: mark.card.id as number, occurrenceId: mark.occurrence.id as number }
}

function reveal(client: ApiClient, user: User, cardId: number, occurrenceId: number) {
  return client
    .post(`/cards/${cardId}/reveal`)
    .json({ what: 'translation', occurrenceId })
    .loginAs(user)
}

test.group('Significado em português dos sentidos (VUL-45)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => {
      app.container.restore(Clock)
      app.container.restore(Ai)
    }
  })

  test('o primeiro que pede gera e guarda; o seguinte recebe do banco, sem IA', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const { senses } = await word('en', 'like', ['find enjoyable', 'similar'])

    const first = await markAnalyzed(client, ana, 'en', 'I like tea.', 'like')
    const revealed = await reveal(client, ana, first.cardId, first.occurrenceId)
    revealed.assertStatus(200)
    assert.deepEqual(data(revealed).translations[0], {
      lang: 'pt',
      definition: 'pt(find enjoyable)',
    })
    // só o sentido pedido foi à IA
    assert.lengthOf(ai.glossCalls, 1)
    assert.deepEqual(
      ai.glossCalls[0].item.senses.map((sense) => sense.sense_id),
      [senses[0].id]
    )
    assert.equal(ai.glossCalls[0].item.term, 'like')

    const saved = await Sense.findOrFail(senses[0].id)
    assert.equal(saved.glossPt, 'pt(find enjoyable)')
    assert.equal(saved.glossPtSource, 'ia')
    const calls = await AiCall.query().where('purpose', 'significado')
    assert.lengthOf(calls, 1)
    assert.equal(calls[0].userId, ana.id)

    // outra pessoa, outro texto: o mesmo sentido já vem pronto
    const second = await markAnalyzed(client, bia, 'en', 'They like music.', 'like')
    const again = data(await reveal(client, bia, second.cardId, second.occurrenceId))
    assert.equal(again.translations[0].definition, 'pt(find enjoyable)')
    assert.lengthOf(ai.glossCalls, 1)
  })

  test('no mandarim, o português vem antes do inglês', async ({ client, assert }) => {
    app.container.swap(Ai, () => Ai.with(new FakeAiProvider()))
    const ana = await createUser('ana@prosa.test')
    await word('zh', '喜欢', ['to like'])

    const marked = await markAnalyzed(client, ana, 'zh', '我喜欢茶。', '喜欢')
    const revealed = data(await reveal(client, ana, marked.cardId, marked.occurrenceId))

    assert.deepEqual(
      revealed.translations.map((item: { lang: string }) => item.lang),
      ['pt', 'en']
    )
    assert.equal(revealed.translations[0].definition, 'pt(to like)')
  })

  test('"não é esse" gera o português de todos os sentidos num pedido só', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    await word('en', 'like', ['find enjoyable', 'similar', 'a preference'])

    const marked = await markAnalyzed(client, ana, 'en', 'I like tea.', 'like')
    const response = await client.get(`/occurrences/${marked.occurrenceId}/senses`).loginAs(ana)
    response.assertStatus(200)

    assert.deepEqual(
      data(response).map((choice: { translation: string }) => choice.translation),
      ['pt(find enjoyable)', 'pt(similar)', 'pt(a preference)']
    )
    assert.lengthOf(ai.glossCalls, 1)
    assert.lengthOf(ai.glossCalls[0].item.senses, 3)
  })

  test('nunca troca o significado que já existe (o do admin fica)', async ({ client, assert }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word('en', 'like', ['find enjoyable', 'similar'])
    senses[1].glossPt = 'parecido com'
    senses[1].glossPtSource = 'admin'
    await senses[1].save()

    const marked = await markAnalyzed(client, ana, 'en', 'I like tea.', 'like')
    const choices = data(
      await client.get(`/occurrences/${marked.occurrenceId}/senses`).loginAs(ana)
    )

    assert.equal(choices[1].translation, 'parecido com')
    assert.deepEqual(
      ai.glossCalls[0].item.senses.map((sense) => sense.sense_id),
      [senses[0].id]
    )
    const admin = await Sense.findOrFail(senses[1].id)
    assert.equal(admin.glossPtSource, 'admin')
  })

  test('resposta que não serve: tenta mais uma vez e guarda só o que passou', async ({
    client,
    assert,
  }) => {
    const ai = new FakeAiProvider()
    ai.gloss = (item, attempt) =>
      attempt === 1
        ? { senses: [{ sense_id: 999_999, gloss_pt: 'de outro sentido' }] }
        : {
            senses: [
              { sense_id: item.senses[0].sense_id, gloss_pt: 'gostar' },
              { sense_id: item.senses[1].sense_id, gloss_pt: 'x'.repeat(500) },
            ],
          }
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    const { senses } = await word('en', 'like', ['find enjoyable', 'similar'])

    const marked = await markAnalyzed(client, ana, 'en', 'I like tea.', 'like')
    const choices = data(
      await client.get(`/occurrences/${marked.occurrenceId}/senses`).loginAs(ana)
    )

    assert.lengthOf(ai.glossCalls, 2)
    assert.equal(choices[0].translation, 'gostar')
    assert.isNull(choices[1].translation)
    const second = await Sense.findOrFail(senses[1].id)
    assert.isNull(second.glossPt)
    const calls = await AiCall.query().where('purpose', 'significado').orderBy('id')
    const statuses = calls.map((call) => call.status)
    assert.deepEqual(statuses, ['invalida', 'ok'])
  })

  test('IA fora: nada trava, o painel mostra o que já havia', async ({ client, assert }) => {
    const ai = new FakeAiProvider()
    ai.gloss = () => {
      throw new AiError('provedor_fora', 'fora do ar')
    }
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    await word('zh', '喜欢', ['to like'])

    const marked = await markAnalyzed(client, ana, 'zh', '我喜欢茶。', '喜欢')
    const revealed = await reveal(client, ana, marked.cardId, marked.occurrenceId)

    revealed.assertStatus(200)
    assert.deepEqual(data(revealed).translations, [{ lang: 'en', definition: 'to like' }])
    assert.lengthOf(ai.glossCalls, 1)
    const sense = await Sense.query().firstOrFail()
    assert.isNull(sense.glossPt)
  })

  test('no limite de gasto do app, não chama a IA', async ({ client, assert, cleanup }) => {
    const ai = new FakeAiProvider()
    app.container.swap(Ai, () => Ai.with(ai))
    const ana = await createUser('ana@prosa.test')
    await word('zh', '喜欢', ['to like'])
    const marked = await markAnalyzed(client, ana, 'zh', '我喜欢茶。', '喜欢')
    const before = aiConfig.userDailyUsd
    aiConfig.userDailyUsd = 0
    cleanup(() => {
      aiConfig.userDailyUsd = before
    })

    const revealed = await reveal(client, ana, marked.cardId, marked.occurrenceId)

    revealed.assertStatus(200)
    assert.lengthOf(ai.glossCalls, 0)
    assert.equal(data(revealed).translations[0].lang, 'en')
  })
})
