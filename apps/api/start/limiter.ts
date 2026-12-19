/*
|--------------------------------------------------------------------------
| Define HTTP limiters
|--------------------------------------------------------------------------
|
| The "limiter.define" method creates an HTTP middleware to apply rate
| limits on a route or a group of routes. Feel free to define as many
| throttle middleware as needed.
|
*/

import limiter from '@adonisjs/limiter/services/main'

export const LOGIN_ATTEMPTS = 5
export const SIGNUP_ATTEMPTS = 5
export const AUDIO_REQUESTS = 60

const TOO_MANY_ATTEMPTS = 'Muitas tentativas. Aguarde um pouco e tente de novo.'

/**
 * Login: 5 tentativas por minuto por IP. Quem insiste depois de
 * estourar o limite fica bloqueado por 15 minutos.
 */
export const throttleLogin = limiter.define('login', (ctx) => {
  return limiter
    .allowRequests(LOGIN_ATTEMPTS)
    .every('1 minute')
    .blockFor('15 minutes')
    .usingKey(`login_${ctx.request.ip()}`)
    .limitExceeded((error) => error.setMessage(TOO_MANY_ATTEMPTS))
})

/**
 * Cadastro: 5 tentativas a cada 15 minutos por IP, para ninguém
 * ficar chutando códigos de convite.
 */
export const throttleSignup = limiter.define('signup', (ctx) => {
  return limiter
    .allowRequests(SIGNUP_ATTEMPTS)
    .every('15 minutes')
    .usingKey(`signup_${ctx.request.ip()}`)
    .limitExceeded((error) => error.setMessage(TOO_MANY_ATTEMPTS))
})

/**
 * Áudio: 60 pedidos por minuto por usuário. O gasto de verdade é
 * controlado pelos limites de caracteres (config/audio.ts); isto só
 * segura um laço descontrolado.
 */
export const throttleAudio = limiter.define('audio', (ctx) => {
  return limiter
    .allowRequests(AUDIO_REQUESTS)
    .every('1 minute')
    .usingKey(`audio_${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => error.setMessage(TOO_MANY_ATTEMPTS))
})

/**
 * Correção da revisão: 30 pedidos por minuto por usuário (cada um pode
 * chamar a IA). O gasto da chave do app tem limite próprio (config/ai.ts).
 */
export const throttleCorrections = limiter.define('corrections', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('1 minute')
    .usingKey(`corrections_${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => error.setMessage(TOO_MANY_ATTEMPTS))
})

/**
 * Transcrição da resposta falada: 30 gravações por minuto por usuário. O
 * gasto da chave do app tem limite próprio, em segundos (config/speech.ts).
 */
export const throttleTranscriptions = limiter.define('transcriptions', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('1 minute')
    .usingKey(`transcriptions_${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => error.setMessage(TOO_MANY_ATTEMPTS))
})

/**
 * Nota de pronúncia: 30 gravações por minuto por usuário. O gasto da chave
 * do app tem limite próprio, em segundos (config/pronunciation.ts).
 */
export const throttlePronunciations = limiter.define('pronunciations', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('1 minute')
    .usingKey(`pronunciations_${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => error.setMessage(TOO_MANY_ATTEMPTS))
})

/**
 * Traduzir a palavra ou a frase no leitor: 30 pedidos por minuto por usuário (cada um
 * pode chamar a IA). O gasto da chave do app tem limite próprio (config/ai.ts).
 */
export const throttleTranslations = limiter.define('translations', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('1 minute')
    .usingKey(`translations_${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => error.setMessage(TOO_MANY_ATTEMPTS))
})

/**
 * Escrever um texto no nível da pessoa (VUL-50): cada pedido chama a IA uma
 * ou duas vezes, com um texto inteiro de resposta. O gasto da chave do app tem
 * limite próprio (config/ai.ts).
 */
export const throttleTextWriting = limiter.define('text_writing', (ctx) => {
  return limiter
    .allowRequests(6)
    .every('1 minute')
    .usingKey(`text_writing_${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => error.setMessage(TOO_MANY_ATTEMPTS))
})
