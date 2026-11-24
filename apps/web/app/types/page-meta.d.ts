declare module '#app' {
  interface PageMeta {
    /** Rota acessível sem login (ver middleware/auth.global.ts). */
    public?: boolean
  }
}

export {}
