/* eslint-disable prettier/prettier */
import type { AdonisEndpoint } from '@tuyau/core/types'
import type { Registry } from './schema.d.ts'
import type { ApiDefinition } from './tree.d.ts'

export type { Route, Path } from './schema.d.ts'

const placeholder: any = {}

const routes = {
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
  'queue': {
    methods: ["GET","HEAD"],
    pattern: '/queue',
    tokens: [[0,"queue"]],
    types: placeholder as Registry['queue']['types'],
  },
  'cards.store': {
    methods: ["POST"],
    pattern: '/cards',
    tokens: [[0,"cards"]],
    types: placeholder as Registry['cards.store']['types'],
  },
  'cards.answer': {
    methods: ["POST"],
    pattern: '/cards/:id/answer',
    tokens: [[0,"cards"],[1,"id"],[0,"answer"]],
    types: placeholder as Registry['cards.answer']['types'],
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
