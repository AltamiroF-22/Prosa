import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import User from '#models/user'
import { LOGIN_ATTEMPTS, SIGNUP_ATTEMPTS } from '#start/limiter'
import { PASSWORD, createAdmin, createInvite, createUser } from '#tests/helpers'

function cleanSlate() {
  return async () => {
    await limiter.clear()
    return testUtils.db().truncate()
  }
}

test.group('Cadastro com convite', (group) => {
  group.each.setup(cleanSlate())

  test('cria um member com um convite válido e marca o convite como usado', async ({
    client,
    assert,
  }) => {
    const invite = await createInvite()

    const response = await client.post('/auth/signup').json({
      fullName: 'Ana Souza',
      email: 'Ana@Prosa.test',
      password: PASSWORD,
      inviteCode: invite.code.toLowerCase(),
    })

    response.assertStatus(200)
    const { user, token } = response.body().data
    assert.isString(token)
    assert.deepEqual(user, {
      id: user.id,
      fullName: 'Ana Souza',
      email: 'ana@prosa.test',
      role: 'member',
    })

    await invite.refresh()
    assert.equal(invite.usedBy, user.id)
    assert.isNotNull(invite.usedAt)
  })

  test('o token do cadastro já autentica', async ({ client }) => {
    const invite = await createInvite()
    const signup = await client
      .post('/auth/signup')
      .json({ email: 'ana@prosa.test', password: PASSWORD, inviteCode: invite.code })

    const me = await client.get('/auth/me').bearerToken(signup.body().data.token)

    me.assertStatus(200)
    me.assertBodyContains({ data: { email: 'ana@prosa.test', role: 'member' } })
  })

  test('recusa cadastro sem código de convite', async ({ client, assert }) => {
    // O cliente tipado exige inviteCode; o teste manda o corpo sem ele de propósito
    const payload = { email: 'ana@prosa.test', password: PASSWORD }
    const response = await client.post('/auth/signup').json(payload as never)

    response.assertStatus(422)
    response.assertBodyContains({ errors: [{ field: 'inviteCode' }] })
    assert.isNull(await User.findBy('email', 'ana@prosa.test'))
  })

  test('recusa código de convite que não existe', async ({ client, assert }) => {
    const response = await client
      .post('/auth/signup')
      .json({ email: 'ana@prosa.test', password: PASSWORD, inviteCode: 'AAAA-BBBB-CCCC' })

    response.assertStatus(422)
    response.assertBodyContains({
      errors: [{ field: 'inviteCode', message: 'Convite inválido ou já utilizado' }],
    })
    assert.isNull(await User.findBy('email', 'ana@prosa.test'))
  })

  test('um convite só vale para um cadastro', async ({ client, assert }) => {
    const invite = await createInvite()
    const first = await client
      .post('/auth/signup')
      .json({ email: 'ana@prosa.test', password: PASSWORD, inviteCode: invite.code })
    first.assertStatus(200)

    const second = await client
      .post('/auth/signup')
      .json({ email: 'bia@prosa.test', password: PASSWORD, inviteCode: invite.code })

    second.assertStatus(422)
    second.assertBodyContains({ errors: [{ field: 'inviteCode' }] })
    assert.isNull(await User.findBy('email', 'bia@prosa.test'))
  })

  test('recusa e-mail já cadastrado sem gastar o convite', async ({ client, assert }) => {
    const admin = await createAdmin()
    const invite = await createInvite(admin)

    const response = await client
      .post('/auth/signup')
      .json({ email: admin.email, password: PASSWORD, inviteCode: invite.code })

    response.assertStatus(422)
    response.assertBodyContains({ errors: [{ field: 'email' }] })

    await invite.refresh()
    assert.isNull(invite.usedBy)
    assert.isNull(invite.usedAt)
  })

  test('recusa senha curta sem gastar o convite', async ({ client, assert }) => {
    const invite = await createInvite()

    const response = await client
      .post('/auth/signup')
      .json({ email: 'ana@prosa.test', password: 'curta', inviteCode: invite.code })

    response.assertStatus(422)
    response.assertBodyContains({ errors: [{ field: 'password' }] })

    await invite.refresh()
    assert.isNull(invite.usedBy)
  })

  test('ninguém vira admin pelo cadastro', async ({ client, assert }) => {
    const invite = await createInvite()

    // "role" não faz parte do cadastro: vai no corpo como um cliente malicioso mandaria
    const payload = {
      email: 'ana@prosa.test',
      password: PASSWORD,
      inviteCode: invite.code,
      role: 'admin',
    }
    const response = await client.post('/auth/signup').json(payload)

    response.assertStatus(200)
    assert.equal(response.body().data.user.role, 'member')
    const user = await User.findByOrFail('email', 'ana@prosa.test')
    assert.equal(user.role, 'member')
  })

  test('não devolve a senha', async ({ client, assert }) => {
    const invite = await createInvite()

    const response = await client
      .post('/auth/signup')
      .json({ email: 'ana@prosa.test', password: PASSWORD, inviteCode: invite.code })

    assert.notProperty(response.body().data.user, 'password')
  })
})

test.group('Login e logout', (group) => {
  group.each.setup(cleanSlate())

  test('entra com e-mail e senha e recebe um token', async ({ client, assert }) => {
    await createUser('ana@prosa.test')

    const response = await client
      .post('/auth/login')
      .json({ email: 'ANA@prosa.test', password: PASSWORD })

    response.assertStatus(200)
    assert.isString(response.body().data.token)
    response.assertBodyContains({ data: { user: { email: 'ana@prosa.test', role: 'member' } } })
  })

  test('recusa senha errada', async ({ client, assert }) => {
    await createUser('ana@prosa.test')

    const response = await client
      .post('/auth/login')
      .json({ email: 'ana@prosa.test', password: 'senha-errada' })

    response.assertStatus(400)
    assert.notProperty(response.body(), 'data')
  })

  test('recusa e-mail que não existe com a mesma resposta da senha errada', async ({ client }) => {
    const response = await client
      .post('/auth/login')
      .json({ email: 'ninguem@prosa.test', password: PASSWORD })

    response.assertStatus(400)
  })

  test('o admin criado por comando entra e aparece como admin', async ({ client }) => {
    await createAdmin('admin@prosa.test')

    const response = await client
      .post('/auth/login')
      .json({ email: 'admin@prosa.test', password: PASSWORD })

    response.assertStatus(200)
    response.assertBodyContains({ data: { user: { role: 'admin' } } })
  })

  test('logout invalida o token', async ({ client }) => {
    await createUser('ana@prosa.test')
    const login = await client
      .post('/auth/login')
      .json({ email: 'ana@prosa.test', password: PASSWORD })
    const token = login.body().data.token

    const logout = await client.post('/auth/logout').bearerToken(token)
    logout.assertStatus(200)

    const me = await client.get('/auth/me').bearerToken(token)
    me.assertStatus(401)
  })

  test('logout exige estar logado', async ({ client }) => {
    const response = await client.post('/auth/logout')

    response.assertStatus(401)
  })
})

test.group('Quem sou eu', (group) => {
  group.each.setup(cleanSlate())

  test('recusa quem não mandou token', async ({ client }) => {
    const response = await client.get('/auth/me')

    response.assertStatus(401)
  })

  test('recusa token inventado', async ({ client }) => {
    const response = await client.get('/auth/me').bearerToken('oat_MQ.token-que-nao-existe')

    response.assertStatus(401)
  })

  test('devolve o usuário dono do token', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const login = await client
      .post('/auth/login')
      .json({ email: 'ana@prosa.test', password: PASSWORD })

    const response = await client.get('/auth/me').bearerToken(login.body().data.token)

    response.assertStatus(200)
    assert.deepEqual(response.body().data, {
      id: ana.id,
      fullName: null,
      email: 'ana@prosa.test',
      role: 'member',
    })
  })

  test('isolamento: cada usuário só enxerga a si mesmo', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')

    const loginAna = await client
      .post('/auth/login')
      .json({ email: 'ana@prosa.test', password: PASSWORD })
    const loginBia = await client
      .post('/auth/login')
      .json({ email: 'bia@prosa.test', password: PASSWORD })
    const tokenAna = loginAna.body().data.token
    const tokenBia = loginBia.body().data.token
    assert.notEqual(tokenAna, tokenBia)

    const meAna = await client.get('/auth/me').bearerToken(tokenAna)
    const meBia = await client.get('/auth/me').bearerToken(tokenBia)

    assert.equal(meAna.body().data.id, ana.id)
    assert.equal(meAna.body().data.email, 'ana@prosa.test')
    assert.equal(meBia.body().data.id, bia.id)
    assert.equal(meBia.body().data.email, 'bia@prosa.test')

    // Nada da Bia vaza na resposta da Ana, e vice-versa
    assert.notInclude(JSON.stringify(meAna.body()), 'bia@prosa.test')
    assert.notInclude(JSON.stringify(meBia.body()), 'ana@prosa.test')
  })

  test('isolamento: o logout de um usuário não derruba o outro', async ({ client }) => {
    await createUser('ana@prosa.test')
    await createUser('bia@prosa.test')
    const loginAna = await client
      .post('/auth/login')
      .json({ email: 'ana@prosa.test', password: PASSWORD })
    const loginBia = await client
      .post('/auth/login')
      .json({ email: 'bia@prosa.test', password: PASSWORD })

    await client.post('/auth/logout').bearerToken(loginAna.body().data.token)

    const meAna = await client.get('/auth/me').bearerToken(loginAna.body().data.token)
    const meBia = await client.get('/auth/me').bearerToken(loginBia.body().data.token)
    meAna.assertStatus(401)
    meBia.assertStatus(200)
    meBia.assertBodyContains({ data: { email: 'bia@prosa.test' } })
  })
})

test.group('Rate limit', (group) => {
  group.each.setup(cleanSlate())

  test('bloqueia o login depois de muitas tentativas', async ({ client }) => {
    await createUser('ana@prosa.test')
    const attempt = () =>
      client.post('/auth/login').json({ email: 'ana@prosa.test', password: 'senha-errada' })

    for (let i = 0; i < LOGIN_ATTEMPTS; i++) {
      const response = await attempt()
      response.assertStatus(400)
    }

    const blocked = await attempt()
    blocked.assertStatus(429)

    // Nem a senha certa passa enquanto durar o bloqueio
    const correct = await client
      .post('/auth/login')
      .json({ email: 'ana@prosa.test', password: PASSWORD })
    correct.assertStatus(429)
  })

  test('bloqueia o cadastro depois de muitas tentativas', async ({ client, assert }) => {
    const invite = await createInvite()
    const attempt = (inviteCode: string) =>
      client.post('/auth/signup').json({ email: 'ana@prosa.test', password: PASSWORD, inviteCode })

    for (let i = 0; i < SIGNUP_ATTEMPTS; i++) {
      const response = await attempt('AAAA-BBBB-CCCC')
      response.assertStatus(422)
    }

    // Nem o convite válido passa depois de estourar o limite
    const blocked = await attempt(invite.code)
    blocked.assertStatus(429)
    assert.isNull(await User.findBy('email', 'ana@prosa.test'))
    await invite.refresh()
    assert.isFalse(invite.isUsed)
  })
})
