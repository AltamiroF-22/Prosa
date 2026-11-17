import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { errors } from '@vinejs/vine'

export default class AdminCreate extends BaseCommand {
  static commandName = 'admin:create'
  static description = 'Cria o primeiro usuário do Prosa, com papel "admin"'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'E-mail do admin' })
  declare email?: string

  @flags.string({ description: 'Senha do admin (mínimo de 8 caracteres)' })
  declare password?: string

  @flags.string({ description: 'Nome do admin' })
  declare name?: string

  async run() {
    const { default: User } = await import('#models/user')
    const { createAdminValidator } = await import('#validators/user')

    if (await User.findBy('role', 'admin')) {
      this.logger.error('Já existe um admin. Os demais usuários entram com convite.')
      this.exitCode = 1
      return
    }

    const email = this.email ?? (await this.prompt.ask('E-mail'))
    const fullName = this.name ?? (await this.prompt.ask('Nome'))
    const password = this.password ?? (await this.prompt.secure('Senha (mínimo de 8 caracteres)'))

    try {
      const data = await createAdminValidator.validate({ email, password, fullName })

      if (await User.findBy('email', data.email)) {
        this.logger.error('Este e-mail já está cadastrado.')
        this.exitCode = 1
        return
      }

      const user = await User.create({ ...data, role: 'admin' })
      this.logger.success(`Admin criado: ${user.email}`)
    } catch (error) {
      if (error instanceof errors.E_VALIDATION_ERROR) {
        for (const { message } of error.messages) {
          this.logger.error(message)
        }
        this.exitCode = 1
        return
      }
      throw error
    }
  }
}
