/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  health: typeof routes['health']
  auth: {
    signup: typeof routes['auth.signup']
    login: typeof routes['auth.login']
    me: typeof routes['auth.me']
    logout: typeof routes['auth.logout']
  }
  queue: typeof routes['queue']
  cards: {
    store: typeof routes['cards.store']
    answer: typeof routes['cards.answer']
  }
}
