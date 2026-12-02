import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Sense from '#models/sense'
import DictionaryImporter from '#services/dictionary/dictionary_importer'
import { createLexemes, createUser } from '#tests/helpers'

async function senseIds() {
  const senses = await Sense.query().orderBy('id')
  return senses.map((sense) => sense.id)
}

test.group('Importação dos sentidos', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('é idempotente e mantém o id dos sentidos', async ({ assert }) => {
    const [like] = await createLexemes('en', 1, 'like')
    let glosses = ['find enjoyable', 'resembling or similar']
    const senses = (term: string) =>
      term === like.term
        ? glosses.map((glossEn, i) => ({
            reading: null,
            partOfSpeech: 'v',
            glossEn,
            sourceRef: `ref-${i}`,
          }))
        : []
    const importer = new DictionaryImporter()

    const first = await importer.replaceSenses('en', 'oewn', senses)
    const ids = await senseIds()
    const second = await importer.replaceSenses('en', 'oewn', senses)

    assert.deepEqual(first, { lexemes: 1, senses: 2, removed: 0 })
    assert.deepEqual(second, first)
    assert.deepEqual(await senseIds(), ids)

    // o texto muda no arquivo: a linha é atualizada, não duplicada
    glosses = ['to find enjoyable', 'resembling or similar']
    await importer.replaceSenses('en', 'oewn', senses)
    const updated = await Sense.query().orderBy('id')
    assert.deepEqual(
      updated.map((sense) => [sense.id, sense.glossEn]),
      [
        [ids[0], 'to find enjoyable'],
        [ids[1], 'resembling or similar'],
      ]
    )
  })

  test('sentido que saiu do arquivo some, e o criado pela IA para um usuário fica', async ({
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const [like] = await createLexemes('en', 1, 'like')
    const importer = new DictionaryImporter()
    await importer.replaceSenses('en', 'oewn', () => [
      { reading: null, partOfSpeech: 'v', glossEn: 'find enjoyable', sourceRef: 'a' },
      { reading: null, partOfSpeech: 'a', glossEn: 'similar', sourceRef: 'b' },
    ])
    await Sense.create({
      lexemeId: like.id,
      language: 'en',
      glossEn: 'sentido da IA',
      source: 'ia',
      ownerUserId: ana.id,
    })

    const result = await importer.replaceSenses('en', 'oewn', () => [
      { reading: null, partOfSpeech: 'v', glossEn: 'find enjoyable', sourceRef: 'a' },
    ])

    assert.equal(result.removed, 1)
    const left = await Sense.query().orderBy('id')
    assert.deepEqual(
      left.map((sense) => sense.glossEn),
      ['find enjoyable', 'sentido da IA']
    )
  })
})
