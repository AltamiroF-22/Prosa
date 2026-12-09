import type { SentenceChange } from '../study.js'
import type { ChangeGuide } from './adapter.js'

/**
 * O "?" de cada mudança na Revisão, no inglês: o que ela é (em português,
 * para quem nem conhece o nome) e como se faz em inglês, com um exemplo.
 * Texto escrito à mão; a IA não entra aqui.
 */
export const EN_CHANGE_GUIDES: Record<SentenceChange, ChangeGuide> = {
  negativa: {
    what: 'Dizer que algo NÃO acontece.',
    how: 'Use don’t, doesn’t ou didn’t + o verbo na forma base. Se a frase já tem um auxiliar (is, are, can, will, have…), basta pôr not depois dele.',
    example: { from: 'She likes tea.', to: 'She doesn’t like tea.' },
  },
  afirmativa: {
    what: 'Tirar o “não” da frase: dizer que algo acontece.',
    how: 'Remova o not (ou o don’t, doesn’t, didn’t) e devolva o verbo à forma certa para o sujeito e o tempo.',
    example: { from: 'He didn’t call me.', to: 'He called me.' },
  },
  pergunta: {
    what: 'Transformar a frase numa pergunta de sim ou não.',
    how: 'Leve o auxiliar para antes do sujeito (is, are, can, have…). Sem auxiliar, comece com do, does ou did e deixe o verbo na forma base. Termine com “?”.',
    example: { from: 'You need help.', to: 'Do you need help?' },
  },
  passado: {
    what: 'Contar como algo que já aconteceu e terminou (passado simples: “eu fiz”).',
    how: 'O verbo vai para o passado: o regular ganha -ed (work → worked) e o irregular muda (go → went, see → saw). Is/are viram was/were.',
    example: { from: 'I see the problem.', to: 'I saw the problem.' },
  },
  futuro: {
    what: 'Dizer que algo vai acontecer.',
    how: 'Use will + o verbo na forma base, ou am/is/are going to + o verbo (mais comum para planos).',
    example: { from: 'We meet at six.', to: 'We will meet at six.' },
  },
  present_perfect: {
    what: 'Um tempo que não existe igual no português: liga o passado ao agora. Serve para algo que já aconteceu sem dizer quando (“já visitei”) ou que começou antes e continua (“moro aqui há anos”).',
    how: 'Use have + o particípio do verbo (worked, seen, been, made). Com he, she e it, use has. Não junte com uma data no passado (yesterday, in 2020).',
    example: { from: 'I visit London.', to: 'I have visited London.' },
  },
  plural: {
    what: 'Passar o sujeito ou o objeto para o plural (mais de um).',
    how: 'O substantivo ganha -s ou -es (book → books) ou muda (child → children, person → people). O resto acompanha: is → are, this → these, a/an some.',
    example: { from: 'The child plays outside.', to: 'The children play outside.' },
  },
  outro_sujeito: {
    what: 'Trocar quem faz a ação pelo sujeito que o card pede.',
    how: 'Ajuste o verbo ao sujeito novo: no presente, he/she/it ganham -s (I work → she works) e am/are/is mudam. Os possessivos acompanham (my → her).',
    example: { from: 'I need my keys.', to: 'She needs her keys.' },
  },
  infinitivo: {
    what: 'Usar o verbo na forma “to + verbo” (o infinitivo, como “aprender”), depois de outro verbo.',
    how: 'Ponha antes um verbo como want, need, decide, try ou plan, e o verbo da frase vira to + a forma base.',
    example: { from: 'I learn Spanish.', to: 'I want to learn Spanish.' },
  },
  gerundio: {
    what: 'Usar o verbo com -ing como se fosse um nome (“o ato de…”), e não como o gerúndio “-ndo” do português.',
    how: 'Depois de verbos como enjoy, like, stop, avoid ou finish, ou de uma preposição (about, before, without), o verbo vem com -ing. Ele também pode ser o sujeito da frase.',
    example: { from: 'I swim every day.', to: 'I enjoy swimming every day.' },
  },
  passiva: {
    what: 'Voz passiva: o foco vai para o que sofre a ação, não para quem faz (“o livro foi escrito”).',
    how: 'O objeto vira o sujeito + be no tempo da frase (is, was, has been…) + o particípio (written, made, stolen). Quem fez pode vir com by, ou sumir.',
    example: { from: 'Someone stole my bike.', to: 'My bike was stolen.' },
  },
  discurso_indireto: {
    what: 'Contar o que alguém disse, sem as aspas (“ela disse que…”).',
    how: 'Use said (that) ou told me (that). O tempo do verbo costuma recuar um passo (is → was, will → would, did → had done), e os pronomes mudam para o ponto de vista de quem conta.',
    example: { from: '“I am tired,” she said.', to: 'She said that she was tired.' },
  },
  condicional: {
    what: 'Dizer o que aconteceria numa situação imaginada (“eu faria”, “ela iria”).',
    how: 'Use would + o verbo na forma base. Pode vir com a condição: if + passado (If I had time, I would…).',
    example: { from: 'I help you.', to: 'I would help you.' },
  },
}
