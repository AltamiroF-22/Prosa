export const USER_ROLES = ['admin', 'member'] as const
export type UserRole = (typeof USER_ROLES)[number]

/** Usuário como a API devolve em login, cadastro e "quem sou eu". */
export interface AuthUser {
  id: number
  fullName: string | null
  email: string
  role: UserRole
}

/** Resposta de login e de cadastro. */
export interface AuthSession {
  user: AuthUser
  token: string
}
