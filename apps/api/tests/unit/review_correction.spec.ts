import { test } from '@japa/runner'
import { parseCorrection, wholeSentence } from '#services/ai/review_correction'

const TYPED = '"You need to look at the bigger picture," she explained.'

test.group('Correção da revisão: a conferência', () => {
  test('o trecho que é quase a frase toda vira só o motivo', async ({ assert }) => {
    const correction = await parseCorrection(
      {
        correct: false,
        corrected: '"You don\'t need to look at the bigger picture," she explained.',
        mistakes: [
          {
            wrong: 'You need to look at the bigger picture',
            right: "You don't need to look at the bigger picture",
            why_pt: 'a frase não foi passada para a negativa',
          },
        ],
        tip_pt: '',
        suggested_answer: 'nao_lembrei',
      },
      TYPED
    )

    assert.deepEqual(correction?.mistakes, [
      { wrong: '', right: '', why: 'a frase não foi passada para a negativa' },
    ])
  })

  test('o trecho pequeno fica; o que não está na resposta sai', async ({ assert }) => {
    const correction = await parseCorrection(
      {
        correct: false,
        corrected: "You don't need to look at the bigger picture",
        mistakes: [
          { wrong: 'dont', right: "don't", why_pt: 'apóstrofo' },
          { wrong: 'nada disso', right: 'x', why_pt: 'inventado' },
          { wrong: '', right: 'the', why_pt: 'faltou o artigo' },
        ],
        tip_pt: '',
        suggested_answer: 'travei',
      },
      'You dont need to look at bigger picture'
    )

    assert.deepEqual(correction?.mistakes, [
      { wrong: 'dont', right: "don't", why: 'apóstrofo' },
      { wrong: '', right: 'the', why: 'faltou o artigo' },
    ])
  })

  test('a sugestão vem de acordo com o veredito; sem ela, a correção não serve', async ({
    assert,
  }) => {
    const base = { corrected: 'I like tea.', mistakes: [], tip_pt: 'soa estranho' }
    const wrongButClean = await parseCorrection(
      { ...base, correct: false, suggested_answer: 'limpo' },
      'I likes tea.'
    )
    const rightButForgot = await parseCorrection(
      { ...base, correct: true, suggested_answer: 'nao_lembrei' },
      'I like tea'
    )
    const right = await parseCorrection(
      { ...base, correct: true, suggested_answer: 'limpo' },
      'I like tea'
    )
    const without = await parseCorrection({ ...base, correct: true }, 'I like tea')
    const unknown = await parseCorrection(
      { ...base, correct: true, suggested_answer: 'talvez' },
      'I like tea'
    )

    assert.equal(wrongButClean?.suggested, 'travei')
    assert.equal(rightButForgot?.suggested, 'travei')
    assert.equal(right?.suggested, 'limpo')
    assert.isNull(without)
    assert.isNull(unknown)
  })

  test('wholeSentence: só trechos longos, de 60% da resposta ou mais', ({ assert }) => {
    assert.isFalse(wholeSentence('dont neet', 'You dont neet to look'))
    assert.isFalse(wholeSentence('to look at the', TYPED))
    assert.isTrue(wholeSentence('You need to look at the bigger picture', TYPED))
  })
})
