import { test } from '@japa/runner'
import { SCAFFOLDS } from '@prosa/shared'
import testUtils from '@adonisjs/core/services/test_utils'
import UserLanguageSetting from '#models/user_language_setting'
import { createUser } from '#tests/helpers'

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

test.group('Nível por idioma e andaimes (VUL-44)', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('sem resposta, o nível é nulo e valem os padrões do intermediário', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')

    const response = await client.get('/language-settings').qs({ language: 'zh' }).loginAs(ana)

    response.assertStatus(200)
    const view = data(response)
    assert.isNull(view.level)
    assert.equal(view.newPerDay, 8)
    assert.isFalse(view.newPerDayChosen)
    assert.isTrue(view.scaffolds.leitura_no_texto)
    assert.isFalse(view.scaffolds.pecas)
    assert.deepEqual(view.scaffoldChoices, {})
  })

  test('o iniciante liga os andaimes e tem um limite menor', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')

    const response = await client
      .patch('/language-settings/zh')
      .json({ level: 'iniciante' })
      .loginAs(ana)

    response.assertStatus(200)
    const view = data(response)
    assert.equal(view.level, 'iniciante')
    assert.equal(view.newPerDay, 5)
    assert.deepEqual(Object.values(view.scaffolds), Array(SCAFFOLDS.length).fill(true))

    // o inglês continua sem nível, e sem os andaimes da leitura
    const en = data(await client.get('/language-settings').qs({ language: 'en' }).loginAs(ana))
    assert.isNull(en.level)
    assert.equal(en.newPerDay, 20)
    assert.notProperty(en.scaffolds, 'leitura_no_texto')
    assert.notProperty(en.scaffolds, 'resposta_na_leitura')
    assert.notProperty(en.scaffolds, 'palavras_em_cores')
  })

  test('cada andaime pode ser trocado à mão, e o nível novo volta ao padrão', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await client.patch('/language-settings/zh').json({ level: 'iniciante' }).loginAs(ana)

    const chosen = data(
      await client
        .patch('/language-settings/zh')
        .json({ scaffolds: { pecas: false, frase_curta: true } })
        .loginAs(ana)
    )
    assert.isFalse(chosen.scaffolds.pecas)
    // igual ao padrão do nível: não é escolha
    assert.deepEqual(chosen.scaffoldChoices, { pecas: false })

    const back = data(
      await client
        .patch('/language-settings/zh')
        .json({ scaffolds: { pecas: null } })
        .loginAs(ana)
    )
    assert.isTrue(back.scaffolds.pecas)
    assert.deepEqual(back.scaffoldChoices, {})

    await client
      .patch('/language-settings/zh')
      .json({ scaffolds: { pecas: false } })
      .loginAs(ana)
    const advanced = data(
      await client.patch('/language-settings/zh').json({ level: 'avancado' }).loginAs(ana)
    )
    assert.deepEqual(advanced.scaffoldChoices, {})
    assert.isFalse(advanced.scaffolds.leitura_no_texto)
  })

  test('o limite escolhido à mão fica ao trocar o nível e volta ao padrão com nulo', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')

    await client.patch('/language-settings/en').json({ newPerDay: 12 }).loginAs(ana)
    const beginner = data(
      await client.patch('/language-settings/en').json({ level: 'iniciante' }).loginAs(ana)
    )
    assert.equal(beginner.newPerDay, 12)
    assert.isTrue(beginner.newPerDayChosen)
    assert.equal(beginner.defaultNewPerDay, 10)

    const reset = data(
      await client.patch('/language-settings/en').json({ newPerDay: null }).loginAs(ana)
    )
    assert.equal(reset.newPerDay, 10)
    assert.isFalse(reset.newPerDayChosen)
  })

  test('recusa nível, idioma e limite inválidos', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')

    const invalid = [
      ['zh', { level: 'fluente' }],
      ['fr', { level: 'iniciante' }],
      ['zh', { newPerDay: -1 }],
      ['zh', { scaffolds: { pecas: 'sim' } }],
    ] as const
    for (const [language, body] of invalid) {
      const response = await client.patch(`/language-settings/${language}`).json(body).loginAs(ana)
      response.assertStatus(422)
    }
  })

  test('exige login', async ({ client }) => {
    const show = await client.get('/language-settings').qs({ language: 'zh' })
    show.assertStatus(401)
    const update = await client.patch('/language-settings/zh').json({ level: 'iniciante' })
    update.assertStatus(401)
  })

  test('usuário B não vê nem altera o nível do usuário A', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    await client
      .patch('/language-settings/zh')
      .json({ level: 'iniciante', scaffolds: { pecas: false } })
      .loginAs(ana)

    // B vê o próprio, sem nível
    const seen = data(await client.get('/language-settings').qs({ language: 'zh' }).loginAs(bia))
    assert.isNull(seen.level)

    // e mudar o dele não mexe no de A
    await client.patch('/language-settings/zh').json({ level: 'avancado' }).loginAs(bia)
    const anas = await UserLanguageSetting.query().where('user_id', ana.id)
    assert.lengthOf(anas, 1)
    assert.equal(anas[0].level, 'iniciante')
    assert.deepEqual(anas[0].scaffolds, { pecas: false })

    const own = data(await client.get('/language-settings').qs({ language: 'zh' }).loginAs(ana))
    assert.equal(own.level, 'iniciante')
    assert.isFalse(own.scaffolds.pecas)
  })
})
