import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import hash from '@adonisjs/core/services/hash'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import Invite from '#models/invite'
import AdminCreate from '../../commands/admin_create.js'
import InviteCreate from '../../commands/invite_create.js'
import { PASSWORD, createAdmin, createUser } from '#tests/helpers'

test.group('Comando admin:create', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })

  test('cria o primeiro usuário como admin', async ({ assert }) => {
    const command = await ace.create(AdminCreate, [
      '--email=Admin@Prosa.test',
      `--password=${PASSWORD}`,
      '--name=Admin',
    ])
    await command.exec()

    command.assertSucceeded()
    const admin = await User.findByOrFail('email', 'admin@prosa.test')
    assert.equal(admin.role, 'admin')
    assert.equal(admin.fullName, 'Admin')
    assert.isTrue(await hash.verify(admin.password, PASSWORD))
  })

  test('não cria um segundo admin', async ({ assert }) => {
    await createAdmin('admin@prosa.test')

    const command = await ace.create(AdminCreate, [
      '--email=outro@prosa.test',
      `--password=${PASSWORD}`,
      '--name=Outro',
    ])
    await command.exec()

    command.assertFailed()
    assert.isNull(await User.findBy('email', 'outro@prosa.test'))
  })

  test('recusa senha curta', async ({ assert }) => {
    const command = await ace.create(AdminCreate, [
      '--email=admin@prosa.test',
      '--password=curta',
      '--name=Admin',
    ])
    await command.exec()

    command.assertFailed()
    assert.isNull(await User.findBy('email', 'admin@prosa.test'))
  })
})

test.group('Comando invite:create', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })

  test('cria um convite não usado em nome do admin', async ({ assert }) => {
    const admin = await createAdmin()

    const command = await ace.create(InviteCreate, [])
    await command.exec()

    command.assertSucceeded()
    const invites = await Invite.all()
    assert.lengthOf(invites, 1)
    assert.equal(invites[0].createdBy, admin.id)
    assert.isNull(invites[0].usedBy)
    assert.match(invites[0].code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    command.assertLogMatches(new RegExp(invites[0].code))
  })

  test('cria vários convites com códigos diferentes', async ({ assert }) => {
    await createAdmin()

    const command = await ace.create(InviteCreate, ['--count=3'])
    await command.exec()

    command.assertSucceeded()
    const invites = await Invite.all()
    const codes = invites.map((invite) => invite.code)
    assert.lengthOf(new Set(codes), 3)
  })

  test('falha se ainda não existe admin', async ({ assert }) => {
    const command = await ace.create(InviteCreate, [])
    await command.exec()

    command.assertFailed()
    assert.lengthOf(await Invite.all(), 0)
  })

  test('um member não pode ser o autor do convite', async ({ assert }) => {
    await createAdmin()
    await createUser('ana@prosa.test')

    const command = await ace.create(InviteCreate, ['--by=ana@prosa.test'])
    await command.exec()

    command.assertFailed()
    assert.lengthOf(await Invite.all(), 0)
  })
})
