import vine from '@vinejs/vine'

/**
 * Shared rules for email and password.
 */
const email = () => vine.string().trim().toLowerCase().email().maxLength(254)
const password = () => vine.string().minLength(8).maxLength(72)
const fullName = () => vine.string().trim().minLength(1).maxLength(120).nullable().optional()

/**
 * Cadastro: só com código de convite. O papel não vem do cliente,
 * quem se cadastra é sempre "member".
 */
export const signupValidator = vine.create({
  fullName: fullName(),
  email: email(),
  password: password(),
  inviteCode: vine.string().trim().toUpperCase().maxLength(32),
})

/**
 * Validator to use before validating user credentials
 * during login
 */
export const loginValidator = vine.create({
  email: email(),
  password: vine.string(),
})

/**
 * Dados do primeiro usuário, criado pelo comando "admin:create"
 */
export const createAdminValidator = vine.create({
  fullName: fullName(),
  email: email(),
  password: password(),
})
