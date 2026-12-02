/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import { throttleAudio, throttleLogin, throttleSignup } from '#start/limiter'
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
    router
      .post('cards/:id/reveal', [controllers.Texts, 'reveal'])
      .where('id', router.matchers.number())
      .as('cards.reveal')

    // Fontes e leitor
    router.get('sources', [controllers.Sources, 'index']).as('sources.index')
    router.post('sources', [controllers.Sources, 'store']).as('sources.store')
    router
      .get('texts/:id', [controllers.Texts, 'show'])
      .where('id', router.matchers.number())
      .as('texts.show')
    router
      .post('texts/:id/marks', [controllers.Texts, 'mark'])
      .where('id', router.matchers.number())
      .as('texts.mark')
    router
      .patch('texts/:id/progress', [controllers.Texts, 'progress'])
      .where('id', router.matchers.number())
      .as('texts.progress')
  })
  .use(middleware.auth())

/**
 * Áudio gerado no servidor (fora do core) e a chave de voz do usuário.
 */
router
  .group(() => {
    router.get('audio', [controllers.Audio, 'show']).as('audio.show').use(throttleAudio)
    router.get('audio/settings', [controllers.Audio, 'settings']).as('audio.settings')
    router
      .put('audio/keys/:provider', [controllers.Audio, 'saveKey'])
      .as('audio.keys.save')
      .use(throttleAudio)
    router.delete('audio/keys/:provider', [controllers.Audio, 'deleteKey']).as('audio.keys.delete')
  })
  .use(middleware.auth())
