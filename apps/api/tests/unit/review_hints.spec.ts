import { test } from '@japa/runner'
import { getLanguageAdapter } from '@prosa/shared'
import { containsWord, reviewHints, startOf, type HintCard } from '#services/study/review_hints'

const en = getLanguageAdapter('en')

const card = (data: Partial<HintCard>): HintCard => ({
  kind: 'mudanca',
  reference: 'I went home yesterday.',
  grammarHint: 'o passado de go é irregular',
  termInReference: 'went',
  noteTerm: 'go',
  ...data,
})

test.group('Dicas do card da frase', () => {
  test('a pista, o começo e a palavra flexionada, nessa ordem', ({ assert }) => {
    assert.deepEqual(reviewHints(card({}), en), [
      { kind: 'gramatica', text: 'o passado de go é irregular' },
      { kind: 'comeco', text: 'I w…' },
      { kind: 'palavra', text: 'went' },
    ])
  })

  test('a palavra só entra quando estava escondida', ({ assert }) => {
    // a mesma forma do enunciado: não é dica
    const same = reviewHints(card({ termInReference: 'go', reference: "I don't go home." }), en)
    assert.deepEqual(
      same.map((hint) => hint.kind),
      ['gramatica', 'comeco']
    )
    // no traduzir, o enunciado é em português: a palavra é dica (a da nota, nos cards antigos)
    const translate = reviewHints(
      card({ kind: 'traduzir', reference: 'I go home.', termInReference: null, grammarHint: null }),
      en
    )
    assert.deepEqual(translate, [
      { kind: 'comeco', text: 'I g…' },
      { kind: 'palavra', text: 'go' },
    ])
    // o começo que já mostra a palavra dispensa a dica dela
    const first = reviewHints(
      card({
        kind: 'traduzir',
        reference: 'Go home now.',
        termInReference: 'Go',
        grammarHint: null,
      }),
      en
    )
    assert.deepEqual(first, [{ kind: 'comeco', text: 'Go h…' }])
  })

  test('sem gabarito não há dica; a pista que entrega a resposta sai', ({ assert }) => {
    assert.deepEqual(reviewHints(card({ kind: 'criar', reference: null }), en), [])
    const hints = reviewHints(card({ grammarHint: 'é I went home yesterday' }), en)
    assert.notInclude(
      hints.map((hint) => hint.kind),
      'gramatica'
    )
  })

  test('o começo: a primeira palavra e a primeira letra da seguinte', ({ assert }) => {
    assert.equal(startOf('She likes it.', en), 'She l')
    assert.equal(startOf('“Well, maybe.”', en), '“Well, m')
    assert.equal(startOf('Hello!', en), 'H')
    assert.isNull(startOf('I', en))
    assert.isNull(startOf('...', en))
  })

  test('palavra inteira, sem contar maiúsculas', ({ assert }) => {
    assert.isTrue(containsWord('o passado de Go', 'go'))
    assert.isFalse(containsWord('algo no presente', 'go'))
    assert.isTrue(containsWord('use don’t', "don't"))
    assert.isFalse(containsWord('qualquer', ''))
  })
})
