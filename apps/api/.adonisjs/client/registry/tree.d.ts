/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  drive: {
    fs: {
      serve: typeof routes['drive.fs.serve']
    }
  }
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
    reveal: typeof routes['cards.reveal']
  }
  sources: {
    index: typeof routes['sources.index']
    store: typeof routes['sources.store']
  }
  texts: {
    show: typeof routes['texts.show']
    mark: typeof routes['texts.mark']
    progress: typeof routes['texts.progress']
  }
  audio: {
    show: typeof routes['audio.show']
    settings: typeof routes['audio.settings']
    keys: {
      save: typeof routes['audio.keys.save']
      delete: typeof routes['audio.keys.delete']
    }
  }
}
