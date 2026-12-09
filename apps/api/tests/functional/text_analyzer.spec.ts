import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { getLanguageAdapter, type LanguageCode } from '@prosa/shared'
import Lexeme from '#models/lexeme'
import Card from '#models/card'
import TextAnalyzer from '#services/reading/text_analyzer'
import { wordState } from '#services/study/card_progress'
import { addFirmTranslation, createNotesFor, createUser } from '#tests/helpers'

async function addWords(
  language: LanguageCode,
  terms: string[],
  ownerUserId: number | null = null
) {
  const lexemes: Record<string, Lexeme> = {}
  for (const term of terms) {
    lexemes[term] = await Lexeme.create({
      language,
      term,
      sense: '',
      kind: 'word',
      level: null,
      frequencyRank: null,
      ownerUserId,
    })
  }
  return lexemes
}

function words(tokens: { text: string; isWord: boolean }[]) {
  return tokens.filter((token) => token.isWord).map((token) => token.text)
}

test.group('Leitura: separação com o dicionário', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('mandarim: palavras de 2 e 3 caracteres saem inteiras', async ({ assert }) => {
    const ana = await createUser('ana@prosa.test')
    await addWords('zh', ['了解', '咖啡馆', '老板'])

    const analysis = await new TextAnalyzer().analyze(ana, 'zh', '他了解这家咖啡馆的老板。')

    assert.includeMembers(words(analysis.tokens), ['了解', '咖啡馆', '老板'])
    assert.notInclude(words(analysis.tokens), '。')
  })

  test('mandarim: o dicionário junta o que o segmentador separou', async ({ assert }) => {
    const ana = await createUser('ana@prosa.test')
    const text = '他不知道。'
    // o jieba corta 不 | 知道
    const raw = getLanguageAdapter('zh').tokenize(text)
    assert.deepEqual(words(raw), ['他', '不', '知道'])

    await addWords('zh', ['不知道'])
    const analysis = await new TextAnalyzer().analyze(ana, 'zh', text)

    assert.deepEqual(words(analysis.tokens), ['他', '不知道'])
    const merged = analysis.tokens.find((token) => token.text === '不知道')!
    assert.equal(text.slice(merged.start, merged.end), '不知道')
  })

  test('mandarim: token que o dicionário não tem é quebrado nas palavras dele', async ({
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const text = '我们去北京大学。'
    // o jieba devolve 北京大学 inteiro
    assert.include(words(getLanguageAdapter('zh').tokenize(text)), '北京大学')

    await addWords('zh', ['北京', '大学'])
    const analysis = await new TextAnalyzer().analyze(ana, 'zh', text)

    assert.includeMembers(words(analysis.tokens), ['北京', '大学'])
    assert.notInclude(words(analysis.tokens), '北京大学')
  })

  test('mandarim: se o dicionário tem a palavra inteira, ela não é quebrada', async ({
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await addWords('zh', ['北京', '大学', '北京大学'])

    const analysis = await new TextAnalyzer().analyze(ana, 'zh', '我们去北京大学。')

    assert.include(words(analysis.tokens), '北京大学')
  })

  test('os tokens continuam cobrindo o texto original inteiro', async ({ assert }) => {
    const ana = await createUser('ana@prosa.test')
    await addWords('zh', ['不知道', '北京', '大学'])
    const text = '我们去北京大学，他不知道！\n第二行。'

    const analysis = await new TextAnalyzer().analyze(ana, 'zh', text)

    assert.equal(analysis.tokens.map((token) => token.text).join(''), text)
    for (const token of analysis.tokens) {
      assert.equal(text.slice(token.start, token.end), token.text)
    }
  })

  test('inglês: acha a palavra no dicionário sem diferença de maiúscula', async ({ assert }) => {
    const ana = await createUser('ana@prosa.test')
    const lexemes = await addWords('en', ['the', 'trust', "don't"])

    const analysis = await new TextAnalyzer().analyze(ana, 'en', "The trust? I don't know.")
    const byText = Object.fromEntries(analysis.tokens.map((token) => [token.text, token]))

    assert.equal(byText.The.lexemeId, lexemes.the.id)
    assert.equal(byText.trust.lexemeId, lexemes.trust.id)
    assert.equal(byText["don't"].lexemeId, lexemes["don't"].id)
    assert.isNull(byText.know.lexemeId)
    assert.equal(analysis.wordCount, 5)
  })

  test('palavra com card de algum sentido: sublinhado neutro, sem "dominada"', async ({
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const lexemes = await addWords('en', ['one', 'two', 'three', 'four', 'five'])
    const card = (term: string) =>
      Card.create({
        userId: ana.id,
        lexemeId: lexemes[term].id,
        language: 'en',
        helpReveals: 0,
      })
    await card('one')
    await addFirmTranslation(await card('two'))
    const three = await card('three')
    const [{ reviewCards }] = await createNotesFor(three, ['Three is here.'])
    reviewCards[0].lapses = 2
    await reviewCards[0].save()
    await addFirmTranslation(await card('four'))
    // card arquivado não conta: five fica sem nada
    const archived = await card('five')
    await addFirmTranslation(archived)
    archived.archivedAt = archived.createdAt
    await archived.save()

    const analysis = await new TextAnalyzer().analyze(ana, 'en', 'one two three four five')
    const states = analysis.tokens.filter((token) => token.isWord).map((token) => token.state)

    // a cor de verdade (marcada, alvo, travou) vem da marca do texto, no
    // ReadingService; aqui a palavra só diz que algum sentido tem card
    assert.deepEqual(states, ['estudada', 'estudada', 'estudada', 'estudada', null])
    // cobertura aproximada: tradução firme em two e four, 2 de 5 palavras
    assert.equal(analysis.coverage, 40)
  })

  test('a cor da marca vem das frases do sentido: firme é alvo, 2 lapses é trava', ({ assert }) => {
    assert.equal(wordState({ knownAt: null }), 'user')
    assert.equal(wordState({ knownAt: null }, { lapses: 0, firm: true }), 'alvo')
    assert.equal(wordState({ knownAt: null }, { lapses: 2, firm: true }), 'trava')
    assert.equal(wordState({ knownAt: new Date() }, { lapses: 3, firm: true }), 'sabida')
  })

  test('isolamento: o lexema de A não junta tokens nem colore o texto de B', async ({ assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    await addWords('zh', ['不知道'], ana.id)

    const forAna = await new TextAnalyzer().analyze(ana, 'zh', '他不知道。')
    const forBia = await new TextAnalyzer().analyze(bia, 'zh', '他不知道。')

    assert.include(words(forAna.tokens), '不知道')
    assert.notInclude(words(forBia.tokens), '不知道')
    assert.isTrue(forBia.tokens.every((token) => token.lexemeId === null))
  })
})
