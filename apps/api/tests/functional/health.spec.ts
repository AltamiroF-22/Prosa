import { test } from '@japa/runner'
import env from '#start/env'

test.group('Health check', () => {
  test('GET /health responde ok com o banco no ar', async ({ client }) => {
    const response = await client.get('/health')

    response.assertStatus(200)
    response.assertBody({ status: 'ok' })
  })
})

test.group('CORS', () => {
  test('libera o endereço do front', async ({ client, assert }) => {
    const webUrl = env.get('WEB_URL')
    const response = await client.get('/health').header('origin', webUrl)

    assert.equal(response.header('access-control-allow-origin'), webUrl)
  })

  test('não libera outra origem', async ({ client, assert }) => {
    const response = await client.get('/health').header('origin', 'https://outro-site.example')

    assert.isUndefined(response.header('access-control-allow-origin'))
  })
})
