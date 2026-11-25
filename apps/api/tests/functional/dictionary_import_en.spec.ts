import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import Lexeme from '#models/lexeme'
import DictionaryImportEn from '../../commands/dictionary_import_en.js'

async function importEn() {
  const command = await ace.create(DictionaryImportEn, [])
  await command.exec()
  command.assertSucceeded()
}

async function countRows() {
  const count = async (table: string) => {
    const [row] = await db.from(table).where('language', 'en').count('* as total')
    return Number(row.total)
  }
  return { lexemes: await count('lexemes'), readings: await count('lexeme_readings') }
}

function findEn(term: string) {
  return Lexeme.query()
    .where({ language: 'en', term })
    .preload('readings', (query) => query.orderBy('is_primary', 'desc').orderBy('id'))
    .firstOrFail()
}

test.group('Carga do dicionário: inglês (CEFR-J + ipa-dict + wordfreq)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })
  group.each.timeout(60_000)

  test('rodar duas vezes dá o mesmo número de linhas', async ({ assert }) => {
    await importEn()
    const first = await countRows()

    await importEn()
    const second = await countRows()

    assert.deepEqual(second, first)
    assert.isAbove(first.lexemes, 8000)

    const levels = await db.from('lexemes').where('language', 'en').distinct('level')
    assert.sameMembers(
      levels.map((row) => row.level),
      ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
    )
  })

  test('guarda todas as pronúncias do ipa-dict, a primeira como principal', async ({ assert }) => {
    await importEn()

    const read = await findEn('read')
    assert.deepEqual(
      read.readings.map((reading) => [reading.reading, reading.isPrimary]),
      [
        ['/ˈɹɛd/', true],
        ['/ˈɹid/', false],
      ]
    )
  })

  test('a mesma palavra em várias classes vira uma entrada com o menor nível', async ({
    assert,
  }) => {
    await importEn()

    // CEFR-J: above é adjetivo B1, advérbio A1 e preposição A1
    const above = await Lexeme.query().where({ language: 'en', term: 'above' })
    assert.lengthOf(above, 1)
    assert.equal(above[0].level, 'A1')
  })

  test('grafias alternativas: o termo é a primeira, as outras ajudam a achar a pronúncia', async ({
    assert,
  }) => {
    await importEn()

    const adviser = await findEn('adviser')
    assert.isNotEmpty(adviser.readings)
    assert.isNull(await Lexeme.findBy({ language: 'en', term: 'advisor' }))
  })

  test('expressão vira phrase e, sem IPA na fonte, fica sem leitura', async ({ assert }) => {
    await importEn()

    const busStop = await findEn('bus stop')
    assert.equal(busStop.kind, 'phrase')
    assert.isEmpty(busStop.readings)
  })

  test('frequência vem do wordfreq: "the" é a mais comum', async ({ assert }) => {
    await importEn()

    const the = await findEn('the')
    assert.equal(the.frequencyRank, 1)
  })
})
