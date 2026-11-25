import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import Gloss from '#models/gloss'
import Lexeme from '#models/lexeme'
import DictionaryImportEn from '../../commands/dictionary_import_en.js'
import DictionaryImportEnDefinitions from '../../commands/dictionary_import_en_definitions.js'
import { createUser } from '#tests/helpers'

async function run(command: typeof DictionaryImportEn | typeof DictionaryImportEnDefinitions) {
  const instance = await ace.create(command, [])
  await instance.exec()
  instance.assertSucceeded()
}

async function countOewn() {
  const [row] = await db.from('glosses').where('source', 'oewn').count('* as total')
  return Number(row.total)
}

test.group('Carga do dicionário: definições em inglês (Open English WordNet)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })
  group.each.timeout(90_000)

  test('rodar duas vezes dá o mesmo número de definições', async ({ assert }) => {
    await run(DictionaryImportEn)

    await run(DictionaryImportEnDefinitions)
    const first = await countOewn()
    await run(DictionaryImportEnDefinitions)
    const second = await countOewn()

    assert.equal(second, first)
    assert.isAbove(first, 8000)
  })

  test('guarda até 3 definições em inglês do arquivo, para as palavras do dicionário', async ({
    assert,
  }) => {
    await run(DictionaryImportEn)
    await run(DictionaryImportEnDefinitions)

    const busStop = await Lexeme.query()
      .where({ language: 'en', term: 'bus stop' })
      .preload('glosses')
      .firstOrFail()
    assert.deepEqual(
      busStop.glosses.map((gloss) => [gloss.lang, gloss.source, gloss.definition]),
      [
        [
          'en',
          'oewn',
          'a place on a bus route where buses stop to discharge and take on passengers',
        ],
      ]
    )

    const result = await db.rawQuery(
      "select max(n) as most from (select count(*) as n from glosses where source = 'oewn' group by lexeme_id) as per_word"
    )
    assert.equal(Number(result.rows[0].most), 3)
  })

  test('não mexe em significados de outra fonte nem em lexemas de usuário', async ({ assert }) => {
    await run(DictionaryImportEn)
    const ana = await createUser('ana@prosa.test')
    const trust = await Lexeme.findByOrFail({ language: 'en', term: 'trust', ownerUserId: null })
    await Gloss.create({
      lexemeId: trust.id,
      language: 'en',
      lang: 'pt',
      definition: 'confiança',
      source: 'manual',
    })
    // a Ana tem um lexema próprio com uma palavra que o WordNet conhece
    const own = await Lexeme.create({
      language: 'en',
      term: 'serendipity',
      sense: '',
      kind: 'word',
      level: null,
      frequencyRank: null,
      ownerUserId: ana.id,
    })

    await run(DictionaryImportEnDefinitions)
    await run(DictionaryImportEnDefinitions)

    const manual = await Gloss.query().where({ lexemeId: trust.id, source: 'manual' })
    assert.lengthOf(manual, 1)
    const ownGlosses = await Gloss.query().where('lexeme_id', own.id)
    assert.lengthOf(ownGlosses, 0)
  })
})
