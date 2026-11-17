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
