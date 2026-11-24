export type IconName =
  | 'hoje'
  | 'sessao'
  | 'percepcao'
  | 'fontes'
  | 'leitor'
  | 'video'
  | 'revisao'
  | 'baralhos'
  | 'dados'

export interface MenuItem {
  label: string
  to: string
  icon: IconName
}

/** Itens da barra lateral, na ordem do protótipo. */
export const MENU: MenuItem[] = [
  { label: 'Hoje', to: '/', icon: 'hoje' },
  { label: 'Sessão', to: '/sessao', icon: 'sessao' },
  { label: 'Percepção', to: '/percepcao', icon: 'percepcao' },
  { label: 'Fontes', to: '/fontes', icon: 'fontes' },
  { label: 'Leitor', to: '/leitor', icon: 'leitor' },
  { label: 'Vídeo', to: '/video', icon: 'video' },
  { label: 'Revisão', to: '/revisao', icon: 'revisao' },
  { label: 'Cenários', to: '/cenarios', icon: 'sessao' },
  { label: 'Baralhos', to: '/baralhos', icon: 'baralhos' },
  { label: 'Dados', to: '/dados', icon: 'dados' },
]
