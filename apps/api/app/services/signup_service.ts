import User from '#models/user'
import Invite from '#models/invite'
import db from '@adonisjs/lucid/services/db'
import { errors } from '@vinejs/vine'
import { DateTime } from 'luxon'

type SignupData = {
  fullName?: string | null
  email: string
  password: string
  inviteCode: string
}

function invalid(field: string, rule: string, message: string) {
  return new errors.E_VALIDATION_ERROR([{ field, rule, message }])
}

export default class SignupService {
  /**
   * Cria um "member" consumindo o convite, tudo na mesma transação: ou o
   * usuário existe e o convite fica marcado como usado, ou nada acontece.
   *
   * O convite é conferido antes do e-mail para que só quem tem um convite
   * válido consiga descobrir se um e-mail já está cadastrado.
   */
  async signup({ fullName, email, password, inviteCode }: SignupData) {
    return db.transaction(async (trx) => {
      /**
       * forUpdate trava a linha: dois cadastros simultâneos com o mesmo
       * código não conseguem usar o convite ao mesmo tempo.
       */
      const invite = await Invite.query({ client: trx })
        .where('code', inviteCode)
        .whereNull('used_by')
        .forUpdate()
        .first()

      if (!invite) {
        throw invalid('inviteCode', 'invite', 'Convite inválido ou já utilizado')
      }

      const emailTaken = await User.query({ client: trx }).where('email', email).first()
      if (emailTaken) {
        throw invalid('email', 'unique', 'Este e-mail já está cadastrado')
      }

      const user = await User.create(
        { fullName: fullName ?? null, email, password, role: 'member' },
        { client: trx }
      )

      invite.usedBy = user.id
      invite.usedAt = DateTime.now()
      await invite.save()

      return user
    })
  }
}
