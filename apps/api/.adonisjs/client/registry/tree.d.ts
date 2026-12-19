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
  review: {
    show: typeof routes['review.show']
    answer: typeof routes['review.answer']
    copy: typeof routes['review.copy']
    correction: typeof routes['review.correction']
    translation: typeof routes['review.translation']
  }
  cards: {
    store: typeof routes['cards.store']
    reveal: typeof routes['cards.reveal']
    archive: typeof routes['cards.archive']
    forget: typeof routes['cards.forget']
  }
  sources: {
    index: typeof routes['sources.index']
    store: typeof routes['sources.store']
    difficulty: typeof routes['sources.difficulty']
    write: typeof routes['sources.write']
  }
  texts: {
    show: typeof routes['texts.show']
    mark: typeof routes['texts.mark']
    progress: typeof routes['texts.progress']
    definition: typeof routes['texts.definition']
    wordTranslation: typeof routes['texts.word_translation']
    translation: typeof routes['texts.translation']
    sentenceTranslations: typeof routes['texts.sentence_translations']
    translateSentences: typeof routes['texts.translate_sentences']
    audio: {
      pieces: typeof routes['texts.audio.pieces']
      piece: typeof routes['texts.audio.piece']
      sentences: typeof routes['texts.audio.sentences']
      sentence: typeof routes['texts.audio.sentence']
    }
  }
  readingDoubts: {
    store: typeof routes['reading_doubts.store']
  }
  occurrences: {
    show: typeof routes['occurrences.show']
    destroy: typeof routes['occurrences.destroy']
    senses: typeof routes['occurrences.senses']
    sense: typeof routes['occurrences.sense']
    suggestion: typeof routes['occurrences.suggestion']
    known: typeof routes['occurrences.known']
  }
  decks: {
    index: typeof routes['decks.index']
  }
  audio: {
    show: typeof routes['audio.show']
    timed: typeof routes['audio.timed']
    settings: typeof routes['audio.settings']
    keys: {
      save: typeof routes['audio.keys.save']
      delete: typeof routes['audio.keys.delete']
    }
    voices: typeof routes['audio.voices'] & {
      save: typeof routes['audio.voices.save']
      delete: typeof routes['audio.voices.delete']
    }
  }
  speech: {
    settings: typeof routes['speech.settings']
    transcriptions: typeof routes['speech.transcriptions']
    pronunciations: typeof routes['speech.pronunciations']
  }
  ai: {
    settings: typeof routes['ai.settings']
    provider: typeof routes['ai.provider']
    keys: {
      save: typeof routes['ai.keys.save']
      delete: typeof routes['ai.keys.delete']
    }
  }
  languageSettings: {
    show: typeof routes['languageSettings.show']
    update: typeof routes['languageSettings.update']
  }
  tips: {
    show: typeof routes['tips.show']
    dismiss: typeof routes['tips.dismiss']
  }
}
