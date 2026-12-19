import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import type { LanguageCode, TextDifficulty } from '@prosa/shared'
import Lexeme from '#models/lexeme'
import Text from '#models/text'
import Clock, { FixedClock } from '#services/clock'
import { createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')

type User = Awaited<ReturnType<typeof createUser>>

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

async function word(language: LanguageCode, term: string, level: string | null) {
  return Lexeme.create({
    language,
    term,
    sense: '',
    kind: 'word',
    level,
    frequencyRank: null,
    ownerUserId: null,
  })
}

async function preview(client: ApiClient, user: User, language: LanguageCode, body: string) {
  const response = await client.post('/sources/difficulty').json({ language, body }).loginAs(user)
  response.assertStatus(200)
  return data(response) as TextDifficulty
}

async function paste(client: ApiClient, user: User, language: LanguageCode, body: string) {
  const response = await client
    .post('/sources')
    .json({ language, title: 'Texto', kind: 'texto', body })
    .loginAs(user)
  response.assertStatus(201)
  return data(response)
}

async function shelf(client: ApiClient, user: User, language: LanguageCode) {
  const response = await client.get('/sources').qs({ language }).loginAs(user)
  response.assertStatus(200)
  return data(response) as { textId: number; difficulty: TextDifficulty }[]
}

async function setLevel(client: ApiClient, user: User, language: LanguageCode, level: string) {
  const response = await client
    .patch(`/language-settings/${language}`)
    .json({ level })
    .loginAs(user)
  response.assertStatus(200)
}

const BODY = 'The cats like milk.'

test.group('Dificuldade do texto (VUL-49)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restore(Clock)
  })
  group.each.setup(async () => {
    await word('en', 'the', 'A1')
    await word('en', 'cat', 'A1')
    await word('en', 'like', 'A1')
    await word('en', 'milk', 'A2')
  })

  test('ao colar, antes de salvar: as palavras novas, a faixa e o nível', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await setLevel(client, ana, 'en', 'iniciante')

    const difficulty = await preview(client, ana, 'en', BODY)

    // o iniciante conhece o A1 (cats acha o nível de "cat"); milk (A2) é nova
    assert.equal(difficulty.wordCount, 4)
    assert.equal(difficulty.newWords, 1)
    assert.equal(difficulty.newPercent, 25)
    assert.equal(difficulty.band, 'dificil')
    assert.equal(difficulty.level, 'A2')
    assert.deepInclude(difficulty.levels, { level: 'A1', words: 3 })

    // só um aviso: nada foi salvo
    const texts = await Text.all()
    assert.lengthOf(texts, 0)
  })

  test('o nível declarado muda o que é novo', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')

    // sem responder, vale o intermediário: até B1 é conhecido
    const unset = await preview(client, ana, 'en', BODY)
    assert.equal(unset.newPercent, 0)

    await setLevel(client, ana, 'en', 'iniciante')
    const beginner = await preview(client, ana, 'en', BODY)
    assert.equal(beginner.newPercent, 25)
  })

  test('a palavra fora do dicionário é nova; com card, deixa de ser', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await setLevel(client, ana, 'en', 'iniciante')
    const body = 'The cats like Zorblax.'

    const source = await paste(client, ana, 'en', body)
    assert.equal(source.difficulty.newWords, 1)
    assert.equal(source.difficulty.newPercent, 25)

    const charStart = body.indexOf('Zorblax')
    const marked = await client
      .post(`/texts/${source.textId}/marks`)
      .json({ charStart, charEnd: charStart + 'Zorblax'.length })
      .loginAs(ana)
    marked.assertStatus(201)

    const [item] = await shelf(client, ana, 'en')
    assert.equal(item.difficulty.newWords, 0)
    assert.equal(item.difficulty.band, 'facil')
  })

  test('na estante, cada texto traz a dificuldade, nos dois idiomas', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await word('zh', '我', 'HSK1')
    await word('zh', '喜欢', 'HSK1')
    await word('zh', '咖啡', 'HSK2')
    await setLevel(client, ana, 'zh', 'iniciante')

    await paste(client, ana, 'zh', '我喜欢咖啡。')
    const [zh] = await shelf(client, ana, 'zh')
    assert.equal(zh.difficulty.wordCount, 3)
    assert.equal(zh.difficulty.newWords, 1)
    assert.equal(zh.difficulty.level, 'HSK2')

    await paste(client, ana, 'en', BODY)
    const [en] = await shelf(client, ana, 'en')
    // intermediário (não respondeu no inglês): tudo conhecido
    assert.equal(en.difficulty.newPercent, 0)
  })

  test('usuário B não enxerga o texto de A, e o card de A não vale para B', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    await setLevel(client, ana, 'en', 'iniciante')
    await setLevel(client, bia, 'en', 'iniciante')

    const source = await paste(client, ana, 'en', BODY)
    const charStart = BODY.indexOf('milk')
    await client
      .post(`/texts/${source.textId}/marks`)
      .json({ charStart, charEnd: charStart + 4 })
      .loginAs(ana)
    const forAna = await preview(client, ana, 'en', BODY)
    assert.equal(forAna.newWords, 0)

    assert.lengthOf(await shelf(client, bia, 'en'), 0)
    const forBia = await preview(client, bia, 'en', BODY)
    assert.equal(forBia.newWords, 1)
  })

  test('pede login e valida o texto', async ({ client }) => {
    const anonymous = await client.post('/sources/difficulty').json({ language: 'en', body: BODY })
    anonymous.assertStatus(401)

    const ana = await createUser('ana@prosa.test')
    const empty = await client
      .post('/sources/difficulty')
      .json({ language: 'en', body: '' })
      .loginAs(ana)
    empty.assertStatus(422)
  })
})
