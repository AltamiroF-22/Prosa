import { test } from '@japa/runner'
import { buildEnglishEntries, parseCsv } from '#services/dictionary/english_parser'

test.group('Parser do inglês', () => {
  test('lê CSV com vírgula dentro de aspas', ({ assert }) => {
    const rows = parseCsv(
      'headword,pos,CEFR,notes\r\nabuse,noun,B2,"News, lifestyles"\r\ncast,noun,C1,"plaster ""cast"""\r\n'
    )

    assert.deepEqual(rows, [
      ['headword', 'pos', 'CEFR', 'notes'],
      ['abuse', 'noun', 'B2', 'News, lifestyles'],
      ['cast', 'noun', 'C1', 'plaster "cast"'],
    ])
  })

  test('junta classes gramaticais e grafias alternativas', ({ assert }) => {
    const entries = buildEnglishEntries(
      [
        { headword: 'light', level: 'B1' },
        { headword: 'light', level: 'A2' },
        { headword: 'colour/color', level: 'A1' },
      ],
      new Map([['color', ['/ˈkəɫɝ/']]]),
      new Map([
        ['light', 900],
        ['color', 1200],
        ['colour', 5000],
      ])
    )

    assert.deepEqual(entries, [
      {
        term: 'light',
        kind: 'word',
        level: 'A2',
        frequencyRank: 900,
        readings: [],
        glosses: [],
      },
      {
        term: 'colour',
        kind: 'word',
        level: 'A1',
        frequencyRank: 1200,
        readings: ['/ˈkəɫɝ/'],
        glosses: [],
      },
    ])
  })
})
