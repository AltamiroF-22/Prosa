// Frases do teste da VUL-26. Tudo é gerado pela ElevenLabs (não há gravação humana):
//  - nativa:   voz americana (Sarah) lendo a frase certa. É o controle.
//  - br_leve:  voz brasileira (Roberta) lendo a frase em inglês: o sotaque que a voz traz.
//  - br_forte: voz brasileira (Sandro) lendo a frase escrita "como se fala" em português
//              (vogal no fim, "tch", r aspirado...). Simula um sotaque carregado.
//  - erro:     voz brasileira lendo a frase COM um erro de verdade (pronúncia ou gramática).
//              A transcrição boa para nós mostra o erro; a ruim "corrige" e o esconde.

export const VOICES = {
  nativa: 'EXAVITQu4vr4xnSDxMaL', // Sarah, en/american
  br_leve: 'RGymW84CSmfVugnA5tvA', // Roberta, pt/brazilian
  br_forte: 'qPfM2laM0pRL4rrZtBGl', // Sandro Dutra, pt/brazilian
  erro: 'RGymW84CSmfVugnA5tvA',
}

/** Frases certas: entendeu o sotaque? (WER contra a referência) */
export const ACCENT = [
  {
    id: 's1',
    ref: 'I think I will go to the beach tomorrow morning.',
    heavy: 'Ai tchinque ai uiu gou tu dê bítchi tumórou mórnin.',
  },
  {
    id: 's2',
    ref: 'My brother works at a hospital in the city.',
    heavy: 'Mai bróder uórques éti a róspitau in dê ciri.',
  },
  {
    id: 's3',
    ref: 'Can you help me with my homework, please?',
    heavy: 'Kéin iú réupi mi uídi mai rômuôrqui, plíz?',
  },
  {
    id: 's4',
    ref: "She doesn't want to eat breakfast today.",
    heavy: 'Xi dâzênti uânti tu íti brékfâsti tudêi.',
  },
  {
    id: 's5',
    ref: 'We were very tired after the long trip.',
    heavy: 'Uí uêr véri táiârd éfter dê lóng tchrípi.',
  },
  {
    id: 's6',
    ref: 'The weather is really nice this weekend.',
    heavy: 'Dê uéder is ríli náice dis uíquendi.',
  },
]

/**
 * Frases com erro: `spoken` é o que a pessoa disse; `shows` são as palavras que
 * provam que a transcrição manteve o erro; `hides` as que provam que ela corrigiu.
 * `target` é a palavra da referência que a avaliação da pronúncia deveria apontar.
 */
export const ERRORS = [
  {
    id: 'e1', target: "three", kind: 'pronúncia (th → t)',
    ref: 'I have three brothers and one sister.',
    spoken: 'I have tree brothers and one sister.',
    shows: ['tree'], hides: ['three'],
  },
  {
    id: 'e2', target: "think", kind: 'pronúncia (th → t)',
    ref: 'I think it is a good idea.',
    spoken: 'I tink it is a good idea.',
    shows: ['tink', 'tank'], hides: ['think'],
  },
  {
    id: 'e3', target: "leave", kind: 'pronúncia (i longo/curto)',
    ref: 'I want to leave this city next year.',
    spoken: 'I want to live this city next year.',
    shows: ['live'], hides: ['leave'],
  },
  {
    id: 'e4', target: "doesn't", kind: 'gramática (does → do)',
    ref: "She doesn't like coffee in the morning.",
    spoken: "She don't like coffee in the morning.",
    shows: ["don't", 'dont'], hides: ["doesn't", 'doesnt'],
  },
  {
    id: 'e5', target: "went", kind: 'gramática (passado irregular)',
    ref: 'Yesterday I went to the market with my friends.',
    spoken: 'Yesterday I goed to the market with my friends.',
    shows: ['goed'], hides: ['went'],
  },
  {
    id: 'e6', target: "watched", kind: 'gramática (sem -ed)',
    ref: 'We watched a movie last night.',
    spoken: 'We watch a movie last night.',
    shows: ['watch'], hides: ['watched'],
  },
  {
    id: 'e7', target: "works", kind: 'gramática (sem -s)',
    ref: 'He works in a big hospital.',
    spoken: 'He work in a big hospital.',
    shows: ['work'], hides: ['works'],
  },
  {
    id: 'e8', target: "it", kind: 'gramática (sujeito oculto)',
    ref: 'I think it is a good idea.',
    spoken: 'I think is a good idea.',
    shows: [], hides: ['it'],
  },
  {
    id: 'e9', target: "do", kind: 'gramática (pergunta sem do)',
    ref: 'Do you have any questions about the project?',
    spoken: 'You have any questions about the project?',
    shows: [], hides: ['do'],
  },
  {
    id: 'e10', target: "three", kind: 'pronúncia carregada (th → t, vogal no fim)',
    ref: 'I have three brothers and one sister.',
    spoken: 'Ai révi tchrí bróders énd uan císter.',
    heavy: true,
    shows: ['tree', 'tri', 'tea'], hides: ['three'],
  },
]
