import { test } from '@japa/runner'
import {
  checkWriting,
  parseWriting,
  writingPrompt,
  type WritingInput,
} from '#services/ai/text_writing'

const INPUT: WritingInput = {
  language: 'zh',
  level: 'iniciante',
  targetLevel: 'HSK 1',
  vocabulary: ['我', '喜欢'],
  studied: ['咖啡'],
  topic: 'surpresa',
  length: 'curto',
  focusWords: [],
  previousTitles: ['我的猫'],
  replaceWords: [],
}

test.group('Texto no meu nível: a parte pura (VUL-50)', () => {
  test('confere o tamanho e as palavras novas', ({ assert }) => {
    // curto: 40 palavras, de 20 a 80
    assert.equal(checkWriting('curto', { wordCount: 19, newWords: 0 }), 'tamanho')
    assert.equal(checkWriting('curto', { wordCount: 81, newWords: 0 }), 'tamanho')
    assert.isNull(checkWriting('curto', { wordCount: 40, newWords: 4 }))
    assert.equal(checkWriting('curto', { wordCount: 40, newWords: 5 }), 'nivel')
    assert.isNull(checkWriting('medio', { wordCount: 100, newWords: 10 }))
  })

  test('lê a resposta: título de uma linha, parágrafos sem linhas em branco a mais', async ({
    assert,
  }) => {
    assert.deepEqual(
      await parseWriting({ title: ' 我的猫 ', text: '我喜欢猫。\r\n\r\n\r\n\r\n它很小。' }),
      {
        title: '我的猫',
        text: '我喜欢猫。\n\n它很小。',
      }
    )
    assert.isNull(await parseWriting({ title: 'a\nb', text: 'x' }))
    assert.isNull(await parseWriting({ title: 'a', text: '   ' }))
    assert.isNull(await parseWriting({ text: 'x' }))
  })

  test('o pedido leva o nível, o vocabulário e as palavras a usar (o texto do dia)', ({
    assert,
  }) => {
    const prompt = JSON.parse(writingPrompt({ ...INPUT, focusWords: ['咖啡'] })).write_text
    assert.include(prompt, {
      learner_level: 'beginner',
      dictionary_level: 'HSK 1',
      topic: 'surprise',
      approximate_words: 40,
    })
    assert.deepEqual(prompt.allowed_vocabulary, ['我', '喜欢'])
    assert.deepEqual(prompt.must_use, ['咖啡'])
    assert.deepEqual(prompt.previous_titles, ['我的猫'])

    const themed = JSON.parse(writingPrompt({ ...INPUT, topic: 'comida' })).write_text
    assert.equal(themed.topic, 'Comida')
  })
})
