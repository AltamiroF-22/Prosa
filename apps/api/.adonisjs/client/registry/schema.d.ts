/* eslint-disable prettier/prettier */
/// <reference path="../manifest.d.ts" />

import type { ExtractBody, ExtractErrorResponse, ExtractQuery, ExtractQueryForGet, ExtractRawResponse, ExtractResponse, Method, PathWithRegistry, PatternsByMethod, RouteWithRegistry } from '@tuyau/core/types'
import type { InferInput, SimpleError } from '@vinejs/vine/types'
import type { routes } from './index.ts'

export type ParamValue = string | number | bigint | boolean

export interface Registry {
  'drive.fs.serve': {
    methods: ["GET","HEAD"]
    pattern: '/files/*'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { '*': ParamValue[] }
      query: {}
      response: unknown
      errorResponse: unknown
      rawResponse: ExtractRawResponse<unknown>
    }
  }
  'health': {
    methods: ["GET","HEAD"]
    pattern: '/health'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/health_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/health_controller').default['show']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/health_controller').default['show']>>>
    }
  }
  'auth.signup': {
    methods: ["POST"]
    pattern: '/auth/signup'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/user').signupValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/user').signupValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/new_account_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/new_account_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/new_account_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'auth.login': {
    methods: ["POST"]
    pattern: '/auth/login'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/user').loginValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/user').loginValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'auth.me': {
    methods: ["GET","HEAD"]
    pattern: '/auth/me'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/profile_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/profile_controller').default['show']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/profile_controller').default['show']>>>
    }
  }
  'auth.logout': {
    methods: ["POST"]
    pattern: '/auth/logout'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['destroy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['destroy']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['destroy']>>>
    }
  }
  'review.show': {
    methods: ["GET","HEAD"]
    pattern: '/review'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/review').reviewQueueValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/review_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/review_controller').default['show']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/review_controller').default['show']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'review.answer': {
    methods: ["POST"]
    pattern: '/review/cards/:id/answer'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/review').answerValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/review').answerValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/review_controller').default['answer']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/review_controller').default['answer']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/review_controller').default['answer']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'review.copy': {
    methods: ["POST"]
    pattern: '/review/cards/:id/copy'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/review').copyValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/review').copyValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/review_controller').default['copy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/review_controller').default['copy']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/review_controller').default['copy']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'review.correction': {
    methods: ["POST"]
    pattern: '/review/cards/:id/correction'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/review').correctionValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/review').correctionValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/review_controller').default['correct']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/review_controller').default['correct']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/review_controller').default['correct']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'review.translation': {
    methods: ["POST"]
    pattern: '/review/cards/:id/translation'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/review_controller').default['translate']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/review_controller').default['translate']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/review_controller').default['translate']>>>
    }
  }
  'cards.store': {
    methods: ["POST"]
    pattern: '/cards'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/study').createCardValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/study').createCardValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/cards_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/cards_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/cards_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'cards.reveal': {
    methods: ["POST"]
    pattern: '/cards/:id/reveal'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').revealValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').revealValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['reveal']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['reveal']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['reveal']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'sources.index': {
    methods: ["GET","HEAD"]
    pattern: '/sources'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/reading').listSourcesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'sources.store': {
    methods: ["POST"]
    pattern: '/sources'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').createSourceValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').createSourceValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'sources.difficulty': {
    methods: ["POST"]
    pattern: '/sources/difficulty'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').sourceDifficultyValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').sourceDifficultyValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['difficulty']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['difficulty']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['difficulty']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'sources.write': {
    methods: ["POST"]
    pattern: '/sources/write'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').writeTextValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').writeTextValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['write']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['write']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/sources_controller').default['write']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'texts.show': {
    methods: ["GET","HEAD"]
    pattern: '/texts/:id'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['show']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['show']>>>
    }
  }
  'texts.mark': {
    methods: ["POST"]
    pattern: '/texts/:id/marks'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').markValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').markValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['mark']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['mark']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['mark']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'texts.progress': {
    methods: ["PATCH"]
    pattern: '/texts/:id/progress'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').progressValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').progressValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['progress']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['progress']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['progress']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'texts.definition': {
    methods: ["GET","HEAD"]
    pattern: '/texts/:id/definition'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/reading').definitionValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['definition']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['definition']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['definition']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'texts.word_translation': {
    methods: ["POST"]
    pattern: '/texts/:id/word-translation'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').translationValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').translationValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['translateWord']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['translateWord']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['translateWord']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'texts.translation': {
    methods: ["POST"]
    pattern: '/texts/:id/translation'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').translationValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').translationValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['translate']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['translate']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['translate']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'texts.sentence_translations': {
    methods: ["GET","HEAD"]
    pattern: '/texts/:id/sentence-translations'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['sentences']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['sentences']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['sentences']>>>
    }
  }
  'texts.translate_sentences': {
    methods: ["POST"]
    pattern: '/texts/:id/sentence-translations'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').translationValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').translationValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['translateSentences']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['translateSentences']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['translateSentences']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'reading_doubts.store': {
    methods: ["POST"]
    pattern: '/reading-doubts'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').readingDoubtValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').readingDoubtValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['doubt']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['doubt']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/texts_controller').default['doubt']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'occurrences.show': {
    methods: ["GET","HEAD"]
    pattern: '/occurrences/:id'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['show']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['show']>>>
    }
  }
  'occurrences.destroy': {
    methods: ["DELETE"]
    pattern: '/occurrences/:id'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['destroy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['destroy']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['destroy']>>>
    }
  }
  'occurrences.senses': {
    methods: ["GET","HEAD"]
    pattern: '/occurrences/:id/senses'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['senses']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['senses']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['senses']>>>
    }
  }
  'occurrences.sense': {
    methods: ["PUT"]
    pattern: '/occurrences/:id/sense'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').chooseSenseValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').chooseSenseValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['chooseSense']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['chooseSense']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['chooseSense']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'occurrences.suggestion': {
    methods: ["POST"]
    pattern: '/occurrences/:id/suggestion'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['acceptSuggestion']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['acceptSuggestion']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['acceptSuggestion']>>>
    }
  }
  'occurrences.known': {
    methods: ["PUT"]
    pattern: '/occurrences/:id/known'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/reading').knownValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/reading').knownValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['known']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['known']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/occurrences_controller').default['known']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'decks.index': {
    methods: ["GET","HEAD"]
    pattern: '/decks'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/reading').listDecksValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/decks_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/decks_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/decks_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'cards.archive': {
    methods: ["POST"]
    pattern: '/cards/:id/archive'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/cards_controller').default['archive']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/cards_controller').default['archive']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/cards_controller').default['archive']>>>
    }
  }
  'cards.forget': {
    methods: ["DELETE"]
    pattern: '/cards/:id/known'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/cards_controller').default['forget']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/cards_controller').default['forget']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/cards_controller').default['forget']>>>
    }
  }
  'audio.show': {
    methods: ["GET","HEAD"]
    pattern: '/audio'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/audio').audioValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['show']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['show']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'audio.timed': {
    methods: ["GET","HEAD"]
    pattern: '/audio/timed'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/audio').timedAudioValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['timed']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['timed']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['timed']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'audio.settings': {
    methods: ["GET","HEAD"]
    pattern: '/audio/settings'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['settings']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['settings']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['settings']>>>
    }
  }
  'audio.keys.save': {
    methods: ["PUT"]
    pattern: '/audio/keys/:provider'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/audio').audioKeyValidator)>>
      paramsTuple: [ParamValue]
      params: { provider: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/audio').audioKeyValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['saveKey']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['saveKey']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['saveKey']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'audio.keys.delete': {
    methods: ["DELETE"]
    pattern: '/audio/keys/:provider'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { provider: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['deleteKey']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['deleteKey']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['deleteKey']>>>
    }
  }
  'audio.voices': {
    methods: ["GET","HEAD"]
    pattern: '/audio/voices'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/audio').audioVoicesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['voices']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['voices']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['voices']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'audio.voices.save': {
    methods: ["PUT"]
    pattern: '/audio/voices/:language'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/audio').audioVoiceValidator)>>
      paramsTuple: [ParamValue]
      params: { language: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/audio').audioVoiceValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['saveVoice']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['saveVoice']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['saveVoice']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'audio.voices.delete': {
    methods: ["DELETE"]
    pattern: '/audio/voices/:language'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/audio').audioVoiceParamsValidator)>>
      paramsTuple: [ParamValue]
      params: { language: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/audio').audioVoiceParamsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['deleteVoice']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['deleteVoice']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['deleteVoice']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'texts.audio.pieces': {
    methods: ["GET","HEAD"]
    pattern: '/texts/:id/audio/pieces'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textPieces']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textPieces']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textPieces']>>>
    }
  }
  'texts.audio.piece': {
    methods: ["GET","HEAD"]
    pattern: '/texts/:id/audio/pieces/:n'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { id: ParamValue; n: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textPiece']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textPiece']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textPiece']>>>
    }
  }
  'texts.audio.sentences': {
    methods: ["GET","HEAD"]
    pattern: '/texts/:id/audio/sentences'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textSentences']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textSentences']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textSentences']>>>
    }
  }
  'texts.audio.sentence': {
    methods: ["GET","HEAD"]
    pattern: '/texts/:id/audio/sentences/:n'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { id: ParamValue; n: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textSentence']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textSentence']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/audio_controller').default['textSentence']>>>
    }
  }
  'speech.settings': {
    methods: ["GET","HEAD"]
    pattern: '/speech/settings'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/speech_controller').default['settings']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/speech_controller').default['settings']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/speech_controller').default['settings']>>>
    }
  }
  'speech.transcriptions': {
    methods: ["POST"]
    pattern: '/speech/transcriptions'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/speech').transcriptionValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/speech').transcriptionValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/speech_controller').default['transcribe']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/speech_controller').default['transcribe']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/speech_controller').default['transcribe']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'speech.pronunciations': {
    methods: ["POST"]
    pattern: '/speech/pronunciations'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/speech').pronunciationValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/speech').pronunciationValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/speech_controller').default['pronounce']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/speech_controller').default['pronounce']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/speech_controller').default['pronounce']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'ai.settings': {
    methods: ["GET","HEAD"]
    pattern: '/ai/settings'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['settings']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['settings']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['settings']>>>
    }
  }
  'ai.provider': {
    methods: ["PUT"]
    pattern: '/ai/provider'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/ai').aiProviderValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/ai').aiProviderValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['choose']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['choose']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['choose']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'ai.keys.save': {
    methods: ["PUT"]
    pattern: '/ai/keys/:provider'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/ai').aiKeyValidator)>>
      paramsTuple: [ParamValue]
      params: { provider: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/ai').aiKeyValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['saveKey']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['saveKey']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['saveKey']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'ai.keys.delete': {
    methods: ["DELETE"]
    pattern: '/ai/keys/:provider'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { provider: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['deleteKey']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['deleteKey']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/ai_controller').default['deleteKey']>>>
    }
  }
  'languageSettings.show': {
    methods: ["GET","HEAD"]
    pattern: '/language-settings'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/language_settings').languageSettingsQueryValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/language_settings_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/language_settings_controller').default['show']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/language_settings_controller').default['show']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'languageSettings.update': {
    methods: ["PATCH"]
    pattern: '/language-settings/:language'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/language_settings').languageSettingsValidator)>>
      paramsTuple: [ParamValue]
      params: { language: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/language_settings').languageSettingsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/language_settings_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/language_settings_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/language_settings_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'tips.show': {
    methods: ["GET","HEAD"]
    pattern: '/tips'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/tips_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/tips_controller').default['show']>>>
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/tips_controller').default['show']>>>
    }
  }
  'tips.dismiss': {
    methods: ["POST"]
    pattern: '/tips/seen'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/tips').dismissTipsValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/tips').dismissTipsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/tips_controller').default['dismiss']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/tips_controller').default['dismiss']>>> | { status: 422; response: { errors: SimpleError[] } }
      rawResponse: ExtractRawResponse<Awaited<ReturnType<import('#controllers/tips_controller').default['dismiss']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
}

export namespace Route {
  export type Request<Name extends keyof typeof routes> = RouteWithRegistry.Request<typeof routes, Name>
  export type Response<Name extends keyof typeof routes> = RouteWithRegistry.Response<typeof routes, Name>
  export type Params<Name extends keyof typeof routes> = RouteWithRegistry.Params<typeof routes, Name>
  export type Body<Name extends keyof typeof routes> = RouteWithRegistry.Body<typeof routes, Name>
  export type Query<Name extends keyof typeof routes> = RouteWithRegistry.Query<typeof routes, Name>
  export type Error<Name extends keyof typeof routes> = RouteWithRegistry.Error<typeof routes, Name>
}

export namespace Path {
  export type Request<M extends Method, P extends PatternsByMethod<typeof routes, M>> =
    PathWithRegistry.Request<typeof routes, M, P>
  export type Response<M extends Method, P extends PatternsByMethod<typeof routes, M>> =
    PathWithRegistry.Response<typeof routes, M, P>
  export type Params<M extends Method, P extends PatternsByMethod<typeof routes, M>> =
    PathWithRegistry.Params<typeof routes, M, P>
  export type Body<M extends Method, P extends PatternsByMethod<typeof routes, M>> =
    PathWithRegistry.Body<typeof routes, M, P>
  export type Query<M extends Method, P extends PatternsByMethod<typeof routes, M>> =
    PathWithRegistry.Query<typeof routes, M, P>
  export type Error<M extends Method, P extends PatternsByMethod<typeof routes, M>> =
    PathWithRegistry.Error<typeof routes, M, P>
}
