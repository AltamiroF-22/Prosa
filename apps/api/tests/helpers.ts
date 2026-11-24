import User from '#models/user'
import Invite from '#models/invite'
import type { UserRole } from '@prosa/shared'

export const PASSWORD = 'senha-de-teste-123'

export async function createUser(email: string, role: UserRole = 'member') {
  return User.create({ fullName: null, email, password: PASSWORD, role })
}

export async function createAdmin(email = 'admin@prosa.test') {
  return createUser(email, 'admin')
}

/**
 * Convite ainda não usado, criado por um admin.
 */
export async function createInvite(admin?: User) {
  const createdBy = admin ?? (await createAdmin())
  return Invite.create({ code: Invite.generateCode(), createdBy: createdBy.id })
}
