import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import Lexeme from '#models/lexeme'
import Gloss from '#models/gloss'
import DictionaryImportZh from '../../commands/dictionary_import_zh.js'

async function importZh(args: string[] = []) {
  const command = await ace.create(DictionaryImportZh, args)
  await command.exec()
  command.assertSucceeded()
}

async function countRows() {
  const count = async (table: string) => {
    const [row] = await db.from(table).where('language', 'zh').count('* as total')
    return Number(row.total)
  }
  return {
    lexemes: await count('lexemes'),
    readings: await count('lexeme_readings'),
    glosses: await count('glosses'),
  }
}

async function readingsOf(term: string) {
  const lexeme = await Lexeme.query()
    .where({ language: 'zh', term })
    .preload('readings', (query) => query.orderBy('is_primary', 'desc').orderBy('id'))
    .firstOrFail()
  return lexeme.readings.map((reading) => ({
    reading: reading.reading,
    isPrimary: reading.isPrimary,
  }))
}

test.group('Carga do dicionário: mandarim (HSK 3.0)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })
  group.each.timeout(60_000)

  test('importa o HSK 3.0 inteiro (1 a 7–9) e rodar duas vezes não duplica nada', async ({
    assert,
  }) => {
    await importZh()
    const first = await countRows()

    await importZh()
    const second = await countRows()

    assert.deepEqual(second, first)
    assert.equal(first.lexemes, 10969)
    assert.isAbove(first.readings, first.lexemes)
    assert.isAbove(first.glosses, first.lexemes)

    const levels = await db.from('lexemes').where('language', 'zh').distinct('level')
    assert.sameMembers(
      levels.map((row) => row.level),
      ['HSK1', 'HSK2', 'HSK3', 'HSK4', 'HSK5', 'HSK6', 'HSK7-9']
    )
  })

  test('了 fica com duas leituras: le (principal) e liǎo', async ({ assert }) => {
    await importZh()

    assert.deepEqual(await readingsOf('了'), [
      { reading: 'le', isPrimary: true },
      { reading: 'liǎo', isPrimary: false },
    ])
  })

  test('guarda nível, frequência e significados do arquivo', async ({ assert }) => {
    await importZh()

    const lexeme = await Lexeme.query()
      .where({ language: 'zh', term: '爱好' })
      .preload('glosses')
      .firstOrFail()
    assert.equal(lexeme.level, 'HSK1')
    assert.equal(lexeme.kind, 'word')
    assert.isNumber(lexeme.frequencyRank)
    assert.isTrue(lexeme.glosses.every((gloss) => gloss.lang === 'en'))
    assert.isTrue(lexeme.glosses.every((gloss) => gloss.source === 'cc-cedict'))
    assert.isNotEmpty(lexeme.glosses)
  })

  test('sobrenome não vira leitura: 白 fica só com bái', async ({ assert }) => {
    await importZh()

    assert.deepEqual(await readingsOf('白'), [{ reading: 'bái', isPrimary: true }])
  })

  test('reimportar não apaga significados de outra fonte', async ({ assert }) => {
    await importZh()
    const lexeme = await Lexeme.findByOrFail({ language: 'zh', term: '爱好' })
    await Gloss.create({
      lexemeId: lexeme.id,
      language: 'zh',
      lang: 'pt',
      definition: 'hobby, passatempo',
      source: 'manual',
    })

    await importZh()

    const manual = await Gloss.query().where({ lexemeId: lexeme.id, source: 'manual' })
    assert.lengthOf(manual, 1)
  })

  test('--max-level limita os níveis importados', async ({ assert }) => {
    await importZh(['--max-level=3'])
    const [upTo3] = await db.from('lexemes').where('language', 'zh').count('* as total')
    assert.equal(Number(upTo3.total), 2209)
    // apaga para conferir o próximo limite do zero (leituras e significados vão junto)
    await db.from('lexemes').where('language', 'zh').delete()

    await importZh(['--max-level=1'])

    const levels = await db.from('lexemes').where('language', 'zh').distinct('level')
    assert.deepEqual(
      levels.map((row) => row.level),
      ['HSK1']
    )
  })
})
