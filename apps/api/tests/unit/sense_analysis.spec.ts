import { test } from '@japa/runner'
import {
  checkMark,
  paragraphAround,
  parseResponse,
  type MarkInput,
  type MarkResult,
} from '#services/ai/sense_analysis'

const body = 'I like tea.\nIt looks like rain, so she gave up.'

const input = (overrides: Partial<MarkInput> = {}): MarkInput => ({
  markId: 'm1',
  start: 2,
  end: 6,
  markedText: 'like',
  sentence: 'I like tea.',
  paragraph: 'I like tea.',
  candidates: [
    { id: 10, reading: null, partOfSpeech: 'v', glossEn: 'find enjoyable', glossPt: null },
    { id: 11, reading: null, partOfSpeech: 'a', glossEn: 'similar', glossPt: null },
  ],
  readings: ['laɪk'],
  ...overrides,
})

const result = (overrides: Partial<MarkResult> = {}): MarkResult => ({
  mark_id: 'm1',
  marked_text: 'like',
  sense_id: 10,
  new_sense: null,
  dictionary_form: 'like',
  suggested_span: null,
  reading: 'laɪk',
  explanation_pt: 'gostar',
  explanation_en: 'to enjoy',
  register: 'neutro',
  ...overrides,
})

const reason = (outcome: ReturnType<typeof checkMark>) => (outcome.ok ? 'ok' : outcome.reason)

test.group('Análise de sentidos: o que o servidor confere', () => {
  test('aceita sentido da lista, leitura do dicionário e trecho idêntico', ({ assert }) => {
    const outcome = checkMark(result(), input(), body)

    assert.isTrue(outcome.ok)
    if (outcome.ok) {
      assert.deepEqual(outcome.mark.sense, { existingId: 10 })
      assert.equal(outcome.mark.reading, 'laɪk')
    }
  })

  test('recusa trecho diferente do texto (nem um espaço a mais)', ({ assert }) => {
    assert.equal(
      reason(checkMark(result({ marked_text: 'Like' }), input(), body)),
      'trecho diferente do texto'
    )
    assert.equal(
      reason(checkMark(result({ marked_text: 'like ' }), input(), body)),
      'trecho diferente do texto'
    )
  })

  test('recusa sense_id fora da lista da marca, e sentido existente e novo juntos', ({
    assert,
  }) => {
    assert.equal(
      reason(checkMark(result({ sense_id: 999 }), input(), body)),
      'sense_id fora da lista'
    )
    assert.equal(
      reason(checkMark(result({ new_sense: { gloss_en: 'x', gloss_pt: 'x' } }), input(), body)),
      'sentido existente e novo ao mesmo tempo'
    )
    assert.equal(reason(checkMark(result({ sense_id: null }), input(), body)), 'sem sentido')
  })

  test('sentido novo quando nenhum candidato serve', ({ assert }) => {
    const outcome = checkMark(
      result({ sense_id: null, new_sense: { gloss_en: 'a fondness', gloss_pt: 'gosto' } }),
      input(),
      body
    )
    assert.isTrue(outcome.ok)
    if (outcome.ok)
      assert.deepEqual(outcome.mark.sense, { glossEn: 'a fondness', glossPt: 'gosto' })
  })

  test('recusa leitura fora do dicionário e leitura diferente da do sentido (行 xíng ≠ háng)', ({
    assert,
  }) => {
    assert.equal(
      reason(checkMark(result({ reading: 'lak' }), input(), body)),
      'leitura fora do dicionário'
    )
    assert.equal(
      reason(checkMark(result({ reading: null }), input(), body)),
      'leitura fora do dicionário'
    )

    const xing = input({
      markedText: '行',
      start: 0,
      end: 1,
      readings: ['háng', 'xíng'],
      candidates: [
        { id: 1, reading: 'háng', partOfSpeech: null, glossEn: 'row', glossPt: null },
        { id: 2, reading: 'xíng', partOfSpeech: null, glossEn: 'to walk', glossPt: null },
      ],
    })
    assert.equal(
      reason(checkMark(result({ marked_text: '行', sense_id: 2, reading: 'háng' }), xing, '行')),
      'leitura diferente da do sentido'
    )
    assert.equal(
      reason(checkMark(result({ marked_text: '行', sense_id: 2, reading: 'xíng' }), xing, '行')),
      'ok'
    )
  })

  test('palavra sem leitura no dicionário: a leitura da IA é ignorada', ({ assert }) => {
    const outcome = checkMark(result({ reading: 'qualquer' }), input({ readings: [] }), body)
    assert.isTrue(outcome.ok)
    if (outcome.ok) assert.isNull(outcome.mark.reading)
  })

  test('trecho sugerido: precisa existir no texto e conter a marca', ({ assert }) => {
    // "gave" em "she gave up."
    const at = body.indexOf('gave')
    const gave = input({ start: at, end: at + 4, markedText: 'gave' })

    const ok = checkMark(result({ marked_text: 'gave', suggested_span: 'gave up' }), gave, body)
    assert.isTrue(ok.ok)
    if (ok.ok) assert.deepEqual(ok.mark.suggestion, { start: at, end: at + 7 })

    assert.equal(
      reason(checkMark(result({ marked_text: 'gave', suggested_span: 'gave in' }), gave, body)),
      'trecho sugerido não está no texto'
    )
    // um "like" que existe no texto, mas não em volta desta marca
    assert.equal(
      reason(checkMark(result({ marked_text: 'gave', suggested_span: 'looks like' }), gave, body)),
      'trecho sugerido não está no texto'
    )
  })

  test('a forma da resposta é conferida com VineJS', async ({ assert }) => {
    assert.isNull(await parseResponse({ marks: [{ mark_id: 'm1' }] }))
    assert.isNull(await parseResponse('não é JSON de objeto'))
    assert.isNull(await parseResponse({ marks: [result({ register: 'inventado' as never })] }))
    assert.lengthOf((await parseResponse({ marks: [result()] }))!, 1)
  })

  test('parágrafo em volta da marca', ({ assert }) => {
    assert.equal(paragraphAround(body, 2, 6), 'I like tea.')
    assert.equal(paragraphAround(body, 17, 21), 'It looks like rain, so she gave up.')
    assert.lengthOf(paragraphAround('a'.repeat(5000), 2500, 2501, 100), 100)
  })
})
