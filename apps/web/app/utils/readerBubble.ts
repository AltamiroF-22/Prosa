import type { DefinitionView, SentenceTranslationView, WordTranslationView } from '@prosa/shared'

/**
 * O que aparece no balão junto da palavra (sem sair do texto): a definição
 * do dicionário ou a tradução, pedidas pelo menu, ou o toque na palavra
 * (`toque`, VUL-47: a leitura e o significado curto). `view` é nulo
 * enquanto o servidor responde.
 */
export type ReaderBubbleState = { id: number; start: number; end: number } & (
  | { kind: 'definicao'; view: DefinitionView | null }
  | { kind: 'toque'; view: DefinitionView | null }
  | { kind: 'traducao'; scope: 'palavra'; title: string; view: WordTranslationView | null }
  | { kind: 'traducao'; scope: 'frase'; title: string; view: SentenceTranslationView | null }
)
