import type { SoundGuide } from '../pronunciation.js'

/**
 * O nome e a dica de cada som do inglês (em IPA, como o provedor da nota de
 * pronúncia devolve), para quem fala português. Escritas à mão, curtas: a
 * tela mostra "o som th de three" e a dica. Som fora da lista fica sem dica.
 */
export const EN_SOUND_GUIDES: Readonly<Record<string, SoundGuide>> = {
  θ: {
    label: 'th',
    tip: 'Ponha a ponta da língua entre os dentes e sopre o ar, sem voz. Não é “t” nem “f”.',
  },
  ð: {
    label: 'th com voz',
    tip: 'A língua entre os dentes, como no th de “think”, mas com a garganta vibrando. Não é “d”.',
  },
  i: {
    label: 'i longo',
    tip: 'Estique o i e sorria: “liiiv”. É mais longo e tenso que o i curto de “live”.',
  },
  ɪ: {
    label: 'i curto',
    tip: 'Um i curto e relaxado, quase um “ê” fechado. Não estique.',
  },
  æ: {
    label: 'a aberto',
    tip: 'Abra bem a boca, entre o “a” e o “é”: “kæt”.',
  },
  ʌ: {
    label: 'a curto',
    tip: 'Um “â” curto e relaxado, com a boca meio aberta.',
  },
  ɑ: {
    label: 'a longo',
    tip: 'Um “á” bem aberto, com a língua baixa no fundo da boca.',
  },
  ə: {
    label: 'vogal fraca',
    tip: 'Bem curta e fraca, quase engolida. Não pronuncie a letra como está escrita.',
  },
  ɚ: {
    label: 'er',
    tip: 'O “r” americano no lugar da vogal: língua puxada para trás, sem encostar no céu da boca.',
  },
  ɝ: {
    label: 'er',
    tip: 'O “r” americano no lugar da vogal: língua puxada para trás, sem encostar no céu da boca.',
  },
  ɹ: {
    label: 'r',
    tip: 'Língua puxada para trás, sem encostar em nada. Não é o r vibrado nem o “rr” de “carro”.',
  },
  h: {
    label: 'h',
    tip: 'Só um sopro leve de ar, como embaçar um espelho. Não é o “rr” de “carro”.',
  },
  l: {
    label: 'l',
    tip: 'A ponta da língua toca atrás dos dentes de cima, também no fim da palavra: não vira “u”.',
  },
  w: {
    label: 'w',
    tip: 'Comece com os lábios bem redondos, como num “u”, e passe logo para a vogal.',
  },
  ŋ: {
    label: 'ng',
    tip: 'Um som nasal no fundo da boca, sem soltar um “g” nem pôr vogal depois.',
  },
  u: {
    label: 'u longo',
    tip: 'Um “u” longo, com os lábios bem redondos e para a frente.',
  },
  ʊ: {
    label: 'u curto',
    tip: 'Um “u” curto e relaxado, com os lábios pouco arredondados.',
  },
  z: {
    label: 'z',
    tip: 'Com voz, a garganta vibrando: “iz”, não “is”.',
  },
  v: {
    label: 'v',
    tip: 'Os dentes de cima no lábio de baixo, com voz. Não vire “f” nem engula o v.',
  },
  t: {
    label: 't',
    tip: 'Um “t” seco, com um sopro no começo da palavra. Não vira “tch”: “tu”, não “tchu”.',
  },
  d: {
    label: 'd',
    tip: 'Um “d” seco. Não vira “dj”: “du”, não “dju”.',
  },
  k: {
    label: 'k',
    tip: 'Solte um sopro de ar junto do k no começo da palavra.',
  },
  p: {
    label: 'p',
    tip: 'Solte um sopro de ar junto do p no começo da palavra.',
  },
  oʊ: {
    label: 'ou',
    tip: 'Faça o “ôu” inteiro, terminando com os lábios redondos.',
  },
  eɪ: {
    label: 'ei',
    tip: 'Faça o “êi” inteiro: não é um “ê” só.',
  },
  ɛ: {
    label: 'é',
    tip: 'Um “é” curto e aberto, como em “pé”.',
  },
  s: {
    label: 's',
    tip: 'Um “s” sem voz, como um assobio. Não ponha vogal antes (“ischool”).',
  },
}
