import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import UserTip from '#models/user_tip'
import Clock, { FixedClock } from '#services/clock'
import { createUser } from '#tests/helpers'

const NOON = new Date('2026-03-10T15:00:00Z')
const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

test.group('Primeiros passos: as dicas (VUL-51)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    app.container.swap(Clock, () => new FixedClock(NOON))
    return () => app.container.restore(Clock)
  })

  test('a pessoa nova não viu nenhuma; a dispensada não volta', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')

    const fresh = await client.get('/tips').loginAs(ana)
    fresh.assertStatus(200)
    assert.deepEqual(data(fresh), { seen: [] })

    const dismissed = await client
      .post('/tips/seen')
      .json({ tips: ['marcar'] })
      .loginAs(ana)
    dismissed.assertStatus(200)
    assert.deepEqual(data(dismissed), { seen: ['marcar'] })

    // repetir não duplica nem muda a data; pular as outras junta, na ordem das dicas
    await client
      .post('/tips/seen')
      .json({ tips: ['primeira_marca', 'tocar_palavra', 'marcar'] })
      .loginAs(ana)
    const later = await client.get('/tips').loginAs(ana)
    assert.deepEqual(data(later), { seen: ['tocar_palavra', 'marcar', 'primeira_marca'] })
    const rows = await UserTip.query().where('user_id', ana.id)
    assert.lengthOf(rows, 3)
    // a data vem do Clock
    assert.isTrue(rows.every((row) => row.seenAt.toMillis() === NOON.getTime()))
  })

  test('usuário B não enxerga nem altera as dicas de A', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    await client
      .post('/tips/seen')
      .json({ tips: ['tocar_palavra', 'marcar'] })
      .loginAs(ana)

    const forBia = await client.get('/tips').loginAs(bia)
    assert.deepEqual(data(forBia), { seen: [] })

    await client
      .post('/tips/seen')
      .json({ tips: ['primeira_marca'] })
      .loginAs(bia)
    const forAna = await client.get('/tips').loginAs(ana)
    assert.deepEqual(data(forAna), { seen: ['tocar_palavra', 'marcar'] })
  })

  test('valida as dicas e pede login', async ({ client }) => {
    const anonymous = await client.get('/tips')
    anonymous.assertStatus(401)

    const ana = await createUser('ana@prosa.test')
    const unknown = await client
      .post('/tips/seen')
      .json({ tips: ['outra' as 'marcar'] })
      .loginAs(ana)
    unknown.assertStatus(422)
    const empty = await client.post('/tips/seen').json({ tips: [] }).loginAs(ana)
    empty.assertStatus(422)
  })
})
