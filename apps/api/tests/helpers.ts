import User from '#models/user'
import Invite from '#models/invite'
import Lexeme from '#models/lexeme'
import type { LanguageCode, UserRole } from '@prosa/shared'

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

/**
 * `count` palavras de teste no dicionário: termo-1, termo-2…
 */
export async function createLexemes(
  language: LanguageCode,
  count: number,
  prefix: string = language
) {
  const lexemes: Lexeme[] = []
  for (let i = 1; i <= count; i++) {
    lexemes.push(
      await Lexeme.create({
        language,
        term: `${prefix}-${i}`,
        sense: '',
        kind: 'word',
        level: null,
        frequencyRank: i,
      })
    )
  }
  return lexemes
}
