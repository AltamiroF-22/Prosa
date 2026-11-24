// localStorage pode não existir ou estar bloqueado (janela anônima, testes).
// Nesses casos o app segue funcionando, só não lembra entre visitas.

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStored(key: string, value: string | null) {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // sem armazenamento: segue só em memória
  }
}
