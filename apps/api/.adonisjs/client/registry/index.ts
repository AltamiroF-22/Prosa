/* eslint-disable prettier/prettier */
import type { AdonisEndpoint } from '@tuyau/core/types'
import type { Registry } from './schema.d.ts'
import type { ApiDefinition } from './tree.d.ts'

export type { Route, Path } from './schema.d.ts'

const placeholder: any = {}

const routes = {
  'drive.fs.serve': {
    methods: ["GET","HEAD"],
    pattern: '/files/*',
    tokens: [[0,"files"],[2,"*"]],
    types: placeholder as Registry['drive.fs.serve']['types'],
  },
  'health': {
    methods: ["GET","HEAD"],
    pattern: '/health',
    tokens: [[0,"health"]],
    types: placeholder as Registry['health']['types'],
  },
  'auth.signup': {
    methods: ["POST"],
    pattern: '/auth/signup',
    tokens: [[0,"auth"],[0,"signup"]],
    types: placeholder as Registry['auth.signup']['types'],
  },
  'auth.login': {
    methods: ["POST"],
    pattern: '/auth/login',
    tokens: [[0,"auth"],[0,"login"]],
    types: placeholder as Registry['auth.login']['types'],
  },
  'auth.me': {
    methods: ["GET","HEAD"],
    pattern: '/auth/me',
    tokens: [[0,"auth"],[0,"me"]],
    types: placeholder as Registry['auth.me']['types'],
  },
  'auth.logout': {
    methods: ["POST"],
    pattern: '/auth/logout',
    tokens: [[0,"auth"],[0,"logout"]],
    types: placeholder as Registry['auth.logout']['types'],
  },
  'review.show': {
    methods: ["GET","HEAD"],
    pattern: '/review',
    tokens: [[0,"review"]],
    types: placeholder as Registry['review.show']['types'],
  },
  'review.answer': {
    methods: ["POST"],
    pattern: '/review/cards/:id/answer',
    tokens: [[0,"review"],[0,"cards"],[1,"id"],[0,"answer"]],
    types: placeholder as Registry['review.answer']['types'],
  },
  'review.copy': {
    methods: ["POST"],
    pattern: '/review/cards/:id/copy',
    tokens: [[0,"review"],[0,"cards"],[1,"id"],[0,"copy"]],
    types: placeholder as Registry['review.copy']['types'],
  },
  'review.correction': {
    methods: ["POST"],
    pattern: '/review/cards/:id/correction',
    tokens: [[0,"review"],[0,"cards"],[1,"id"],[0,"correction"]],
    types: placeholder as Registry['review.correction']['types'],
  },
  'review.translation': {
    methods: ["POST"],
    pattern: '/review/cards/:id/translation',
    tokens: [[0,"review"],[0,"cards"],[1,"id"],[0,"translation"]],
    types: placeholder as Registry['review.translation']['types'],
  },
  'cards.store': {
    methods: ["POST"],
    pattern: '/cards',
    tokens: [[0,"cards"]],
    types: placeholder as Registry['cards.store']['types'],
  },
  'cards.reveal': {
    methods: ["POST"],
    pattern: '/cards/:id/reveal',
    tokens: [[0,"cards"],[1,"id"],[0,"reveal"]],
    types: placeholder as Registry['cards.reveal']['types'],
  },
  'sources.index': {
    methods: ["GET","HEAD"],
    pattern: '/sources',
    tokens: [[0,"sources"]],
    types: placeholder as Registry['sources.index']['types'],
  },
  'sources.store': {
    methods: ["POST"],
    pattern: '/sources',
    tokens: [[0,"sources"]],
    types: placeholder as Registry['sources.store']['types'],
  },
  'sources.difficulty': {
    methods: ["POST"],
    pattern: '/sources/difficulty',
    tokens: [[0,"sources"],[0,"difficulty"]],
    types: placeholder as Registry['sources.difficulty']['types'],
  },
  'sources.write': {
    methods: ["POST"],
    pattern: '/sources/write',
    tokens: [[0,"sources"],[0,"write"]],
    types: placeholder as Registry['sources.write']['types'],
  },
  'texts.show': {
    methods: ["GET","HEAD"],
    pattern: '/texts/:id',
    tokens: [[0,"texts"],[1,"id"]],
    types: placeholder as Registry['texts.show']['types'],
  },
  'texts.mark': {
    methods: ["POST"],
    pattern: '/texts/:id/marks',
    tokens: [[0,"texts"],[1,"id"],[0,"marks"]],
    types: placeholder as Registry['texts.mark']['types'],
  },
  'texts.progress': {
    methods: ["PATCH"],
    pattern: '/texts/:id/progress',
    tokens: [[0,"texts"],[1,"id"],[0,"progress"]],
    types: placeholder as Registry['texts.progress']['types'],
  },
  'texts.definition': {
    methods: ["GET","HEAD"],
    pattern: '/texts/:id/definition',
    tokens: [[0,"texts"],[1,"id"],[0,"definition"]],
    types: placeholder as Registry['texts.definition']['types'],
  },
  'texts.word_translation': {
    methods: ["POST"],
    pattern: '/texts/:id/word-translation',
    tokens: [[0,"texts"],[1,"id"],[0,"word-translation"]],
    types: placeholder as Registry['texts.word_translation']['types'],
  },
  'texts.translation': {
    methods: ["POST"],
    pattern: '/texts/:id/translation',
    tokens: [[0,"texts"],[1,"id"],[0,"translation"]],
    types: placeholder as Registry['texts.translation']['types'],
  },
  'texts.sentence_translations': {
    methods: ["GET","HEAD"],
    pattern: '/texts/:id/sentence-translations',
    tokens: [[0,"texts"],[1,"id"],[0,"sentence-translations"]],
    types: placeholder as Registry['texts.sentence_translations']['types'],
  },
  'texts.translate_sentences': {
    methods: ["POST"],
    pattern: '/texts/:id/sentence-translations',
    tokens: [[0,"texts"],[1,"id"],[0,"sentence-translations"]],
    types: placeholder as Registry['texts.translate_sentences']['types'],
  },
  'reading_doubts.store': {
    methods: ["POST"],
    pattern: '/reading-doubts',
    tokens: [[0,"reading-doubts"]],
    types: placeholder as Registry['reading_doubts.store']['types'],
  },
  'occurrences.show': {
    methods: ["GET","HEAD"],
    pattern: '/occurrences/:id',
    tokens: [[0,"occurrences"],[1,"id"]],
    types: placeholder as Registry['occurrences.show']['types'],
  },
  'occurrences.destroy': {
    methods: ["DELETE"],
    pattern: '/occurrences/:id',
    tokens: [[0,"occurrences"],[1,"id"]],
    types: placeholder as Registry['occurrences.destroy']['types'],
  },
  'occurrences.senses': {
    methods: ["GET","HEAD"],
    pattern: '/occurrences/:id/senses',
    tokens: [[0,"occurrences"],[1,"id"],[0,"senses"]],
    types: placeholder as Registry['occurrences.senses']['types'],
  },
  'occurrences.sense': {
    methods: ["PUT"],
    pattern: '/occurrences/:id/sense',
    tokens: [[0,"occurrences"],[1,"id"],[0,"sense"]],
    types: placeholder as Registry['occurrences.sense']['types'],
  },
  'occurrences.suggestion': {
    methods: ["POST"],
    pattern: '/occurrences/:id/suggestion',
    tokens: [[0,"occurrences"],[1,"id"],[0,"suggestion"]],
    types: placeholder as Registry['occurrences.suggestion']['types'],
  },
  'occurrences.known': {
    methods: ["PUT"],
    pattern: '/occurrences/:id/known',
    tokens: [[0,"occurrences"],[1,"id"],[0,"known"]],
    types: placeholder as Registry['occurrences.known']['types'],
  },
  'decks.index': {
    methods: ["GET","HEAD"],
    pattern: '/decks',
    tokens: [[0,"decks"]],
    types: placeholder as Registry['decks.index']['types'],
  },
  'cards.archive': {
    methods: ["POST"],
    pattern: '/cards/:id/archive',
    tokens: [[0,"cards"],[1,"id"],[0,"archive"]],
    types: placeholder as Registry['cards.archive']['types'],
  },
  'cards.forget': {
    methods: ["DELETE"],
    pattern: '/cards/:id/known',
    tokens: [[0,"cards"],[1,"id"],[0,"known"]],
    types: placeholder as Registry['cards.forget']['types'],
  },
  'audio.show': {
    methods: ["GET","HEAD"],
    pattern: '/audio',
    tokens: [[0,"audio"]],
    types: placeholder as Registry['audio.show']['types'],
  },
  'audio.timed': {
    methods: ["GET","HEAD"],
    pattern: '/audio/timed',
    tokens: [[0,"audio"],[0,"timed"]],
    types: placeholder as Registry['audio.timed']['types'],
  },
  'audio.settings': {
    methods: ["GET","HEAD"],
    pattern: '/audio/settings',
    tokens: [[0,"audio"],[0,"settings"]],
    types: placeholder as Registry['audio.settings']['types'],
  },
  'audio.keys.save': {
    methods: ["PUT"],
    pattern: '/audio/keys/:provider',
    tokens: [[0,"audio"],[0,"keys"],[1,"provider"]],
    types: placeholder as Registry['audio.keys.save']['types'],
  },
  'audio.keys.delete': {
    methods: ["DELETE"],
    pattern: '/audio/keys/:provider',
    tokens: [[0,"audio"],[0,"keys"],[1,"provider"]],
    types: placeholder as Registry['audio.keys.delete']['types'],
  },
  'audio.voices': {
    methods: ["GET","HEAD"],
    pattern: '/audio/voices',
    tokens: [[0,"audio"],[0,"voices"]],
    types: placeholder as Registry['audio.voices']['types'],
  },
  'audio.voices.save': {
    methods: ["PUT"],
    pattern: '/audio/voices/:language',
    tokens: [[0,"audio"],[0,"voices"],[1,"language"]],
    types: placeholder as Registry['audio.voices.save']['types'],
  },
  'audio.voices.delete': {
    methods: ["DELETE"],
    pattern: '/audio/voices/:language',
    tokens: [[0,"audio"],[0,"voices"],[1,"language"]],
    types: placeholder as Registry['audio.voices.delete']['types'],
  },
  'texts.audio.pieces': {
    methods: ["GET","HEAD"],
    pattern: '/texts/:id/audio/pieces',
    tokens: [[0,"texts"],[1,"id"],[0,"audio"],[0,"pieces"]],
    types: placeholder as Registry['texts.audio.pieces']['types'],
  },
  'texts.audio.piece': {
    methods: ["GET","HEAD"],
    pattern: '/texts/:id/audio/pieces/:n',
    tokens: [[0,"texts"],[1,"id"],[0,"audio"],[0,"pieces"],[1,"n"]],
    types: placeholder as Registry['texts.audio.piece']['types'],
  },
  'texts.audio.sentences': {
    methods: ["GET","HEAD"],
    pattern: '/texts/:id/audio/sentences',
    tokens: [[0,"texts"],[1,"id"],[0,"audio"],[0,"sentences"]],
    types: placeholder as Registry['texts.audio.sentences']['types'],
  },
  'texts.audio.sentence': {
    methods: ["GET","HEAD"],
    pattern: '/texts/:id/audio/sentences/:n',
    tokens: [[0,"texts"],[1,"id"],[0,"audio"],[0,"sentences"],[1,"n"]],
    types: placeholder as Registry['texts.audio.sentence']['types'],
  },
  'speech.settings': {
    methods: ["GET","HEAD"],
    pattern: '/speech/settings',
    tokens: [[0,"speech"],[0,"settings"]],
    types: placeholder as Registry['speech.settings']['types'],
  },
  'speech.transcriptions': {
    methods: ["POST"],
    pattern: '/speech/transcriptions',
    tokens: [[0,"speech"],[0,"transcriptions"]],
    types: placeholder as Registry['speech.transcriptions']['types'],
  },
  'speech.pronunciations': {
    methods: ["POST"],
    pattern: '/speech/pronunciations',
    tokens: [[0,"speech"],[0,"pronunciations"]],
    types: placeholder as Registry['speech.pronunciations']['types'],
  },
  'ai.settings': {
    methods: ["GET","HEAD"],
    pattern: '/ai/settings',
    tokens: [[0,"ai"],[0,"settings"]],
    types: placeholder as Registry['ai.settings']['types'],
  },
  'ai.provider': {
    methods: ["PUT"],
    pattern: '/ai/provider',
    tokens: [[0,"ai"],[0,"provider"]],
    types: placeholder as Registry['ai.provider']['types'],
  },
  'ai.keys.save': {
    methods: ["PUT"],
    pattern: '/ai/keys/:provider',
    tokens: [[0,"ai"],[0,"keys"],[1,"provider"]],
    types: placeholder as Registry['ai.keys.save']['types'],
  },
  'ai.keys.delete': {
    methods: ["DELETE"],
    pattern: '/ai/keys/:provider',
    tokens: [[0,"ai"],[0,"keys"],[1,"provider"]],
    types: placeholder as Registry['ai.keys.delete']['types'],
  },
  'languageSettings.show': {
    methods: ["GET","HEAD"],
    pattern: '/language-settings',
    tokens: [[0,"language-settings"]],
    types: placeholder as Registry['languageSettings.show']['types'],
  },
  'languageSettings.update': {
    methods: ["PATCH"],
    pattern: '/language-settings/:language',
    tokens: [[0,"language-settings"],[1,"language"]],
    types: placeholder as Registry['languageSettings.update']['types'],
  },
  'tips.show': {
    methods: ["GET","HEAD"],
    pattern: '/tips',
    tokens: [[0,"tips"]],
    types: placeholder as Registry['tips.show']['types'],
  },
  'tips.dismiss': {
    methods: ["POST"],
    pattern: '/tips/seen',
    tokens: [[0,"tips"],[0,"seen"]],
    types: placeholder as Registry['tips.dismiss']['types'],
  },
} as const satisfies Record<string, AdonisEndpoint>

export { routes }

export const registry = {
  routes,
  $tree: {} as ApiDefinition,
}

declare module '@tuyau/core/types' {
  export interface UserRegistry {
    routes: typeof routes
    $tree: ApiDefinition
  }
}
