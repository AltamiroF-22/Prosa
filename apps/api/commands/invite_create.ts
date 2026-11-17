import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class InviteCreate extends BaseCommand {
  static commandName = 'invite:create'
  static description = 'Cria códigos de convite para o cadastro de novos usuários'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.number({ description: 'Quantos convites criar', default: 1 })
  declare count: number

  @flags.string({ description: 'E-mail do admin que está convidando (padrão: o primeiro admin)' })
  declare by?: string

  async run() {
    const { default: User } = await import('#models/user')
    const { default: Invite } = await import('#models/invite')

    if (!Number.isInteger(this.count) || this.count < 1 || this.count > 50) {
      this.logger.error('--count deve ser um número inteiro entre 1 e 50.')
      this.exitCode = 1
      return
    }

    const admins = User.query().where('role', 'admin').orderBy('id')
    if (this.by) {
      admins.where('email', this.by.trim().toLowerCase())
    }
    const admin = await admins.first()

    if (!admin) {
      this.logger.error(
        this.by
          ? `Nenhum admin com o e-mail ${this.by}.`
          : 'Nenhum admin encontrado. Crie um com "node ace admin:create".'
      )
      this.exitCode = 1
      return
    }

    for (let i = 0; i < this.count; i++) {
      const invite = await Invite.create({ code: Invite.generateCode(), createdBy: admin.id })
      this.logger.success(`Convite criado: ${invite.code}`)
    }
  }
}
