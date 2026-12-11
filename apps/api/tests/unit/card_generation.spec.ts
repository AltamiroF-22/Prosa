import { test } from '@japa/runner'
import { SENTENCE_CHANGES } from '@prosa/shared'
import {
  checkHint,
  checkNote,
  parseResponse,
  systemPrompt,
  type NoteInput,
  type NoteResult,
} from '#services/ai/card_generation'
import { changeInstruction } from '#services/study/sentence_changes'

const INPUT: NoteInput = {
  itemId: 'n1',
  term: 'like',
  senseEn: 'to find enjoyable',
  sensePt: 'gostar',
  sentence: 'I like potatoes.',
  changes: SENTENCE_CHANGES,
}

const change = (
  name: NoteResult['changes'][number]['change'],
  reference: string,
  termInReference = 'like',
  detail: string | null = null
) => ({ change: name, reference, term_in_reference: termInReference, detail })

function result(changes: NoteResult['changes'], translation = 'Eu gosto de batatas.') {
  return { item_id: 'n1', translation_pt: translation, changes } satisfies NoteResult
}

test.group('Cards da frase: conferência do servidor', () => {
  test('a pista de gramática fica, a não ser que entregue a resposta ou a palavra escondida', ({
    assert,
  }) => {
    const checked = checkNote(
      {
        item_id: 'n1',
        translation_pt: 'Nós vamos para casa.',
        translation_hint: 'o verbo de ir, no presente',
        changes: [
          { ...change('passado', 'We went home.', 'went'), hint: 'o passado de go é irregular' },
          { ...change('negativa', "We don't go home.", 'go'), hint: 'use do not antes de go' },
          { ...change('pergunta', 'Do we go home?', 'go'), hint: 'É só: Do we go home?' },
        ],
      },
      { ...INPUT, term: 'go', sentence: 'We go home.' }
    )

    assert.isTrue(checked.ok)
    if (!checked.ok) return
    assert.equal(checked.note.translationHint, 'o verbo de ir, no presente')
    assert.deepEqual(
      checked.note.changes.map((item) => [item.change, item.hint]),
      [
        ['passado', 'o passado de go é irregular'],
        // a forma da frase a mudar já está no enunciado
        ['negativa', 'use do not antes de go'],
        // entrega a resposta inteira
        ['pergunta', null],
      ]
    )
    assert.isNull(checkHint('o passado é went', 'We went home.', 'went'))
    // no traduzir, a palavra do card é a terceira dica
    assert.isNull(checkHint('lembre de go', 'We go home.', 'go'))
    assert.equal(checkHint('algo no presente', 'We go home.', 'go'), 'algo no presente')
    assert.isNull(checkHint('  ', 'We go home.', null))
    assert.isNull(checkHint('x'.repeat(201), 'We go home.', null))
  })

  test('a nota passa com a tradução; cada mudança boa vira card', ({ assert }) => {
    const checked = checkNote(
      result([
        change('negativa', "I don't like potatoes."),
        change('passado', 'I liked potatoes.', 'liked'),
        change('pergunta', 'Do you like potatoes?'),
        change('outro_sujeito', 'She likes potatoes.', 'likes', 'she'),
      ]),
      INPUT
    )

    assert.isTrue(checked.ok)
    if (!checked.ok) return
    assert.equal(checked.note.translationPt, 'Eu gosto de batatas.')
    assert.deepEqual(
      checked.note.changes.map((item) => [item.change, item.reference, item.detail]),
      [
        ['negativa', "I don't like potatoes.", null],
        ['passado', 'I liked potatoes.', null],
        ['pergunta', 'Do you like potatoes?', null],
        ['outro_sujeito', 'She likes potatoes.', 'she'],
      ]
    )
    assert.deepEqual(checked.note.rejected, [])
  })

  test('aceita a palavra flexionada: go → went', ({ assert }) => {
    const checked = checkNote(result([change('passado', 'We went home.', 'went')]), {
      ...INPUT,
      term: 'go',
      sentence: 'We go home.',
    })

    assert.isTrue(checked.ok && checked.note.changes.length === 1)
  })

  test('recusa a mudança sem a palavra, igual à frase, repetida, não pedida ou sem "?"', ({
    assert,
  }) => {
    const checked = checkNote(
      result([
        change('negativa', 'I hate potatoes.', 'like'),
        change('passado', 'I like potatoes!'),
        change('futuro', 'I will like potatoes.'),
        change('futuro', 'I am going to like potatoes.'),
        change('pergunta', 'Do you like potatoes.'),
        change('discurso_indireto', 'He said he liked potatoes.', 'liked'),
        change('plural', 'We like potatoes.'),
      ]),
      { ...INPUT, changes: ['negativa', 'passado', 'futuro', 'pergunta', 'discurso_indireto'] }
    )

    assert.isTrue(checked.ok)
    if (!checked.ok) return
    assert.deepEqual(checked.note.changes, [])
    assert.deepEqual(checked.note.rejected, [
      { change: 'negativa', reason: 'referência sem a palavra' },
      { change: 'passado', reason: 'referência igual à frase' },
      { change: 'futuro', reason: 'mudança repetida' },
      { change: 'futuro', reason: 'mudança repetida' },
      { change: 'pergunta', reason: 'pergunta sem "?"' },
      { change: 'discurso_indireto', reason: 'sem o detalhe' },
      { change: 'plural', reason: 'mudança que não foi pedida' },
    ])
  })

  test('a nota não passa sem tradução, ou com a tradução igual à frase', ({ assert }) => {
    assert.deepEqual(checkNote(result([], ''), INPUT), { ok: false, reason: 'sem tradução' })
    assert.deepEqual(checkNote(result([], 'I like potatoes'), INPUT), {
      ok: false,
      reason: 'tradução igual à frase',
    })
  })

  test('o detalhe só fica nas mudanças que precisam dele', ({ assert }) => {
    const checked = checkNote(
      result([change('negativa', "I don't like potatoes.", 'like', 'she')]),
      INPUT
    )
    assert.isTrue(checked.ok && checked.note.changes[0].detail === null)
  })

  test('a resposta fora do formato não serve', async ({ assert }) => {
    assert.isNull(await parseResponse({ items: [{ item_id: 'n1' }] }))
    assert.isNull(
      await parseResponse({
        items: [result([change('voz_media' as never, 'x')])],
      })
    )
    assert.lengthOf((await parseResponse({ items: [result([])] }))!, 1)
  })

  test('o pedido explica cada mudança, e o enunciado diz o que fazer', ({ assert }) => {
    const prompt = systemPrompt('en')
    for (const name of SENTENCE_CHANGES) assert.include(prompt, `- ${name}:`)
    assert.equal(changeInstruction('outro_sujeito', 'she'), 'Troque o sujeito por “she”')
    assert.equal(
      changeInstruction('discurso_indireto', 'He said'),
      'Passe para o discurso indireto, começando com “He said”'
    )
  })
})
