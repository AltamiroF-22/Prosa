import { test } from '@japa/runner'
import { parseHskSenses } from '#services/dictionary/hsk_parser'
import { sensesFor, type Wordnet } from '#services/dictionary/wordnet_parser'

test.group('Sentidos do dicionário', () => {
  test('mandarim: cada significado de cada leitura vira um sentido (行 háng ≠ 行 xíng)', ({
    assert,
  }) => {
    const senses = parseHskSenses(
      [
        {
          simplified: '行',
          level: ['new-1'],
          forms: [
            {
              traditional: '行',
              transcriptions: { pinyin: 'háng' },
              meanings: ['row', 'line', 'CL:個|个[ge4]'],
            },
            {
              traditional: '行',
              transcriptions: { pinyin: 'xíng' },
              meanings: ['to walk', 'Taiwan pr. [xìng] for the behavior-conduct sense', 'row'],
            },
          ],
        },
        // fora do nível pedido: ignorado
        { simplified: '饕餮', level: ['new-7'], forms: [] },
      ],
      3
    )

    assert.deepEqual(
      senses.get('行')!.map((sense) => [sense.reading, sense.glossEn]),
      [
        ['háng', 'row'],
        ['háng', 'line'],
        ['xíng', 'to walk'],
        // o mesmo texto em outra leitura é outro sentido
        ['xíng', 'row'],
      ]
    )
    // a referência não tem caractere que o Postgres recuse, e não se repete
    const refs = senses.get('行')!.map((sense) => sense.sourceRef)
    assert.lengthOf(new Set(refs), 4)
    for (const ref of refs) assert.notInclude(ref, '\u0000')
    assert.isFalse(senses.has('饕餮'))
  })

  test('inglês: um sentido por sentido do WordNet, o mais comum de cada classe primeiro', ({
    assert,
  }) => {
    const wordnet: Wordnet = {
      entries: new Map([
        [
          'like',
          {
            v: {
              sense: [
                { synset: 's-v1', id: 'like%2:1' },
                { synset: 's-v2', id: 'like%2:2' },
              ],
            },
            a: { sense: [{ synset: 's-a1', id: 'like%3:1' }] },
          } as never,
        ],
      ]),
      synsets: new Map([
        ['s-v1', { definition: ['find enjoyable'] }],
        ['s-v2', { definition: ['want to have'] }],
        ['s-a1', { definition: ['resembling or similar'] }],
      ]),
    }

    assert.deepEqual(sensesFor(wordnet, 'Like'), [
      { partOfSpeech: 'v', glossEn: 'find enjoyable', sourceRef: 'like%2:1' },
      { partOfSpeech: 'a', glossEn: 'resembling or similar', sourceRef: 'like%3:1' },
      { partOfSpeech: 'v', glossEn: 'want to have', sourceRef: 'like%2:2' },
    ])
    assert.deepEqual(sensesFor(wordnet, 'nope'), [])
  })
})
