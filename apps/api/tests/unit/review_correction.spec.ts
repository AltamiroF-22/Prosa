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
      },
      'You dont need to look at bigger picture'
    )

    assert.deepEqual(correction?.mistakes, [
      { wrong: 'dont', right: "don't", why: 'apóstrofo' },
      { wrong: '', right: 'the', why: 'faltou o artigo' },
    ])
  })

  test('wholeSentence: só trechos longos, de 60% da resposta ou mais', ({ assert }) => {
    assert.isFalse(wholeSentence('dont neet', 'You dont neet to look'))
    assert.isFalse(wholeSentence('to look at the', TYPED))
    assert.isTrue(wholeSentence('You need to look at the bigger picture', TYPED))
  })
})
