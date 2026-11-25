import { test } from '@japa/runner'
import {
  definitionsFor,
  type Wordnet,
  type WordnetEntry,
} from '#services/dictionary/wordnet_parser'

function fakeWordnet(): Wordnet {
  return {
    entries: new Map<string, WordnetEntry>([
      [
        'trust',
        {
          n: { sense: [{ synset: 'n1' }, { synset: 'n2' }, { synset: 'n3' }] },
          v: { sense: [{ synset: 'v1' }, { synset: 'v2' }] },
        },
      ],
      ['echo', { n: { sense: [{ synset: 'same' }, { synset: 'same' }] } }],
    ]),
    synsets: new Map([
      ['n1', { definition: ['noun one'] }],
      ['n2', { definition: ['noun two'] }],
      ['n3', { definition: ['noun three'] }],
      ['v1', { definition: ['verb one'] }],
      ['v2', { definition: ['verb two'] }],
      ['same', { definition: ['repeated'] }],
    ]),
  }
}

test.group('Parser do WordNet', () => {
  test('alterna as classes: o primeiro sentido de cada uma, depois o segundo', ({ assert }) => {
    assert.deepEqual(definitionsFor(fakeWordnet(), 'trust', 3), [
      'noun one',
      'verb one',
      'noun two',
    ])
  })

  test('respeita o máximo, ignora repetidas e acha sem diferença de maiúscula', ({ assert }) => {
    assert.deepEqual(definitionsFor(fakeWordnet(), 'Trust', 1), ['noun one'])
    assert.deepEqual(definitionsFor(fakeWordnet(), 'echo', 3), ['repeated'])
    assert.deepEqual(definitionsFor(fakeWordnet(), 'nothing', 3), [])
  })
})
