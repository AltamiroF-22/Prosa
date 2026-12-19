import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'health': { paramsTuple?: []; params?: {} }
    'auth.signup': { paramsTuple?: []; params?: {} }
    'auth.login': { paramsTuple?: []; params?: {} }
    'auth.me': { paramsTuple?: []; params?: {} }
    'auth.logout': { paramsTuple?: []; params?: {} }
    'review.show': { paramsTuple?: []; params?: {} }
    'review.answer': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.copy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.correction': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.translation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'cards.store': { paramsTuple?: []; params?: {} }
    'cards.reveal': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sources.index': { paramsTuple?: []; params?: {} }
    'sources.store': { paramsTuple?: []; params?: {} }
    'sources.difficulty': { paramsTuple?: []; params?: {} }
    'sources.write': { paramsTuple?: []; params?: {} }
    'texts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.mark': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.progress': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.definition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.word_translation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.translation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.sentence_translations': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.translate_sentences': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reading_doubts.store': { paramsTuple?: []; params?: {} }
    'occurrences.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.senses': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.sense': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.suggestion': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.known': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'decks.index': { paramsTuple?: []; params?: {} }
    'cards.archive': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'cards.forget': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'audio.show': { paramsTuple?: []; params?: {} }
    'audio.timed': { paramsTuple?: []; params?: {} }
    'audio.settings': { paramsTuple?: []; params?: {} }
    'audio.keys.save': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'audio.keys.delete': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'audio.voices': { paramsTuple?: []; params?: {} }
    'audio.voices.save': { paramsTuple: [ParamValue]; params: {'language': ParamValue} }
    'audio.voices.delete': { paramsTuple: [ParamValue]; params: {'language': ParamValue} }
    'texts.audio.pieces': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.audio.piece': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'n': ParamValue} }
    'texts.audio.sentences': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.audio.sentence': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'n': ParamValue} }
    'speech.settings': { paramsTuple?: []; params?: {} }
    'speech.transcriptions': { paramsTuple?: []; params?: {} }
    'speech.pronunciations': { paramsTuple?: []; params?: {} }
    'ai.settings': { paramsTuple?: []; params?: {} }
    'ai.provider': { paramsTuple?: []; params?: {} }
    'ai.keys.save': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'ai.keys.delete': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'languageSettings.show': { paramsTuple?: []; params?: {} }
    'languageSettings.update': { paramsTuple: [ParamValue]; params: {'language': ParamValue} }
    'tips.show': { paramsTuple?: []; params?: {} }
    'tips.dismiss': { paramsTuple?: []; params?: {} }
  }
  GET: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'health': { paramsTuple?: []; params?: {} }
    'auth.me': { paramsTuple?: []; params?: {} }
    'review.show': { paramsTuple?: []; params?: {} }
    'sources.index': { paramsTuple?: []; params?: {} }
    'texts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.definition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.sentence_translations': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.senses': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'decks.index': { paramsTuple?: []; params?: {} }
    'audio.show': { paramsTuple?: []; params?: {} }
    'audio.timed': { paramsTuple?: []; params?: {} }
    'audio.settings': { paramsTuple?: []; params?: {} }
    'audio.voices': { paramsTuple?: []; params?: {} }
    'texts.audio.pieces': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.audio.piece': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'n': ParamValue} }
    'texts.audio.sentences': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.audio.sentence': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'n': ParamValue} }
    'speech.settings': { paramsTuple?: []; params?: {} }
    'ai.settings': { paramsTuple?: []; params?: {} }
    'languageSettings.show': { paramsTuple?: []; params?: {} }
    'tips.show': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'health': { paramsTuple?: []; params?: {} }
    'auth.me': { paramsTuple?: []; params?: {} }
    'review.show': { paramsTuple?: []; params?: {} }
    'sources.index': { paramsTuple?: []; params?: {} }
    'texts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.definition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.sentence_translations': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.senses': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'decks.index': { paramsTuple?: []; params?: {} }
    'audio.show': { paramsTuple?: []; params?: {} }
    'audio.timed': { paramsTuple?: []; params?: {} }
    'audio.settings': { paramsTuple?: []; params?: {} }
    'audio.voices': { paramsTuple?: []; params?: {} }
    'texts.audio.pieces': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.audio.piece': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'n': ParamValue} }
    'texts.audio.sentences': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.audio.sentence': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'n': ParamValue} }
    'speech.settings': { paramsTuple?: []; params?: {} }
    'ai.settings': { paramsTuple?: []; params?: {} }
    'languageSettings.show': { paramsTuple?: []; params?: {} }
    'tips.show': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'auth.signup': { paramsTuple?: []; params?: {} }
    'auth.login': { paramsTuple?: []; params?: {} }
    'auth.logout': { paramsTuple?: []; params?: {} }
    'review.answer': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.copy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.correction': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'review.translation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'cards.store': { paramsTuple?: []; params?: {} }
    'cards.reveal': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sources.store': { paramsTuple?: []; params?: {} }
    'sources.difficulty': { paramsTuple?: []; params?: {} }
    'sources.write': { paramsTuple?: []; params?: {} }
    'texts.mark': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.word_translation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.translation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.translate_sentences': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reading_doubts.store': { paramsTuple?: []; params?: {} }
    'occurrences.suggestion': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'cards.archive': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'speech.transcriptions': { paramsTuple?: []; params?: {} }
    'speech.pronunciations': { paramsTuple?: []; params?: {} }
    'tips.dismiss': { paramsTuple?: []; params?: {} }
  }
  PATCH: {
    'texts.progress': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'languageSettings.update': { paramsTuple: [ParamValue]; params: {'language': ParamValue} }
  }
  DELETE: {
    'occurrences.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'cards.forget': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'audio.keys.delete': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'audio.voices.delete': { paramsTuple: [ParamValue]; params: {'language': ParamValue} }
    'ai.keys.delete': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
  }
  PUT: {
    'occurrences.sense': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'occurrences.known': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'audio.keys.save': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'audio.voices.save': { paramsTuple: [ParamValue]; params: {'language': ParamValue} }
    'ai.provider': { paramsTuple?: []; params?: {} }
    'ai.keys.save': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}