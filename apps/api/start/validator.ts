/*
|--------------------------------------------------------------------------
| Validator file
|--------------------------------------------------------------------------
|
| The validator file is used for configuring global transforms for VineJS.
| The transform below converts all VineJS date outputs from JavaScript
| Date objects to Luxon DateTime instances, so that validated dates are
| ready to use with Lucid models and other parts of the app that expect
| Luxon DateTime.
|
*/

import { DateTime } from 'luxon'
import vine, { SimpleMessagesProvider, VineDate } from '@vinejs/vine'

declare module '@vinejs/vine/types' {
  interface VineGlobalTransforms {
    date: DateTime
  }
}

VineDate.transform((value) => DateTime.fromJSDate(value))

/**
 * Mensagens de validação em português do Brasil.
 */
vine.messagesProvider = new SimpleMessagesProvider({
  'required': 'Campo obrigatório',
  'string': 'Valor inválido',
  'email': 'Informe um e-mail válido',
  'minLength': 'Use pelo menos {{ min }} caracteres',
  'maxLength': 'Use no máximo {{ max }} caracteres',

  'email.required': 'Informe o e-mail',
  'password.required': 'Informe a senha',
  'password.minLength': 'A senha precisa ter pelo menos {{ min }} caracteres',
  'inviteCode.required': 'Informe o código de convite',
})
