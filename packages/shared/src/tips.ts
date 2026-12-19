/**
 * Os primeiros passos (VUL-51): dicas curtas na própria tela, uma de cada
 * vez, que aparecem uma vez só por pessoa. Quais ela já viu (ou pulou) fica
 * no servidor, para valer em qualquer aparelho.
 *
 * Na ordem em que aparecem no leitor:
 * - `tocar_palavra`: tocar numa palavra ouve (e mostra o significado);
 * - `marcar`: segurar o dedo ou o clique direito marca para estudar;
 * - `primeira_marca`: depois da primeira marca, para onde ela vai (a Revisão).
 */
export const TIPS = ['tocar_palavra', 'marcar', 'primeira_marca'] as const
export type Tip = (typeof TIPS)[number]

/** `GET /tips`: as dicas que a pessoa já viu ou pulou. */
export interface TipsView {
  seen: Tip[]
}
