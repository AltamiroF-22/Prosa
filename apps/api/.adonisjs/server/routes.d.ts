import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'health': { paramsTuple?: []; params?: {} }
    'auth.signup': { paramsTuple?: []; params?: {} }
    'auth.login': { paramsTuple?: []; params?: {} }
    'auth.me': { paramsTuple?: []; params?: {} }
    'auth.logout': { paramsTuple?: []; params?: {} }
    'queue': { paramsTuple?: []; params?: {} }
    'cards.store': { paramsTuple?: []; params?: {} }
    'cards.answer': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'cards.reveal': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sources.index': { paramsTuple?: []; params?: {} }
    'sources.store': { paramsTuple?: []; params?: {} }
    'texts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.mark': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'texts.progress': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  GET: {
    'health': { paramsTuple?: []; params?: {} }
    'auth.me': { paramsTuple?: []; params?: {} }
    'queue': { paramsTuple?: []; params?: {} }
    'sources.index': { paramsTuple?: []; params?: {} }
    'texts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  HEAD: {
    'health': { paramsTuple?: []; params?: {} }
    'auth.me': { paramsTuple?: []; params?: {} }
    'queue': { paramsTuple?: []; params?: {} }
    'sources.index': { paramsTuple?: []; params?: {} }
    'texts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  POST: {
    'auth.signup': { paramsTuple?: []; params?: {} }
    'auth.login': { paramsTuple?: []; params?: {} }
    'auth.logout': { paramsTuple?: []; params?: {} }
    'cards.store': { paramsTuple?: []; params?: {} }
    'cards.answer': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'cards.reveal': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sources.store': { paramsTuple?: []; params?: {} }
    'texts.mark': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  PATCH: {
    'texts.progress': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}