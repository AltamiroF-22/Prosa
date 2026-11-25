/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import { throttleLogin, throttleSignup } from '#start/limiter'
import router from '@adonisjs/core/services/router'
import { controllers } from '#generated/controllers'

router.get('health', [controllers.Health, 'show']).as('health')

router
  .group(() => {
    router.post('signup', [controllers.NewAccount, 'store']).as('signup').use(throttleSignup)
    router.post('login', [controllers.AccessTokens, 'store']).as('login').use(throttleLogin)

    router
      .group(() => {
        router.get('me', [controllers.Profile, 'show']).as('me')
        router.post('logout', [controllers.AccessTokens, 'destroy']).as('logout')
      })
      .use(middleware.auth())
  })
  .prefix('auth')
  .as('auth')

/**
 * Estudo: tudo exige login, e cada serviço filtra pelo usuário logado.
 */
router
  .group(() => {
    router.get('queue', [controllers.Queue, 'show']).as('queue')
    router.post('cards', [controllers.Cards, 'store']).as('cards.store')
    router
      .post('cards/:id/answer', [controllers.Cards, 'answer'])
      .where('id', router.matchers.number())
      .as('cards.answer')
  })
  .use(middleware.auth())
