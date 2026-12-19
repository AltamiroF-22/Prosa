import { afterEach, describe, expect, it } from 'vitest'
import {
  LANGUAGE_CODES,
  NotImplementedError,
  getLanguageAdapter,
  isLanguageCode,
  listLanguageAdapters,
  pickVoice,
  sentenceAround,
  setChineseSegmenter,
  textSentences,
  type Token,
  type LanguageAdapter,
} from '../src/index.js'

describe('LanguageAdapter', () => {
  it('tem uma implementação para cada idioma conhecido', () => {
    expect(LANGUAGE_CODES).toEqual(['en', 'zh'])
    for (const code of LANGUAGE_CODES) {
      expect(getLanguageAdapter(code).code).toBe(code)
    }
  })

  it('lista os adapters na ordem do seletor de idioma', () => {
    expect(listLanguageAdapters().map((adapter) => adapter.label)).toEqual(['English', '中文'])
  })

  it('declara o sistema de leitura de cada idioma', () => {
    expect(getLanguageAdapter('en').readingSystem).toBe('ipa')
    expect(getLanguageAdapter('zh').readingSystem).toBe('pinyin')
  })

  it('traz o limite padrão de palavras novas por dia de cada idioma', () => {
    expect(getLanguageAdapter('en').defaultNewPerDay).toBe(20)
    expect(getLanguageAdapter('zh').defaultNewPerDay).toBe(8)
  })

  it('reconhece só os códigos de idioma conhecidos', () => {
    expect(isLanguageCode('en')).toBe(true)
    expect(isLanguageCode('zh')).toBe(true)
    expect(isLanguageCode('pt')).toBe(false)
    expect(isLanguageCode(undefined)).toBe(false)
  })

  it('traz o locale de cada idioma (voz e corte de frases)', () => {
    expect(getLanguageAdapter('en').locale).toBe('en-US')
    expect(getLanguageAdapter('zh').locale).toBe('zh-CN')
  })

  // A leitura vem do dicionário. Até lá, o método avisa em vez de inventar.
  it.each(LANGUAGE_CODES)('"%s" ainda não implementa a leitura', (code) => {
    const adapter: LanguageAdapter = getLanguageAdapter(code)

    expect(() => adapter.reading('palavra')).toThrow(NotImplementedError)
  })

  it.each(LANGUAGE_CODES)('"%s" supõe conhecido um nível do dicionário que existe', (code) => {
    const adapter = getLanguageAdapter(code)
    for (const level of Object.values(adapter.assumedKnownLevel)) {
      expect(adapter.wordLevels).toContain(level)
    }
  })

  it('mostra o nível do dicionário', () => {
    expect(getLanguageAdapter('zh').levelLabel('HSK7-9')).toBe('HSK 7–9')
    expect(getLanguageAdapter('zh').levelLabel('HSK2')).toBe('HSK 2')
    expect(getLanguageAdapter('en').levelLabel('B1')).toBe('B1')
  })

  it('compara a resposta sem maiúsculas, pontuação e espaços', () => {
    const en = getLanguageAdapter('en')
    const zh = getLanguageAdapter('zh')

    expect(en.matchesAnswer("It's fine.", 'its FINE')).toBe(true)
    expect(en.matchesAnswer('It’s fine.', "it's fine")).toBe(true)
    expect(en.matchesAnswer('It is fine.', 'its fine')).toBe(false)
    expect(en.matchesAnswer('', '')).toBe(false)
    expect(zh.matchesAnswer('上午在公司开会。', '上午 在公司开会')).toBe(true)
    expect(zh.matchesAnswer('周末有空吗？', '周末有空吗?')).toBe(true)
    expect(zh.matchesAnswer('我今天不累。', '我今天很累。')).toBe(false)
  })

  it('o link de ouvir na vida real é do idioma', () => {
    expect(getLanguageAdapter('en').realLifeUrl('push back')).toBe(
      'https://youglish.com/pronounce/push%20back/english'
    )
    expect(getLanguageAdapter('zh').realLifeUrl('火锅')).toBe(
      `https://youglish.com/pronounce/${encodeURIComponent('火锅')}/chinese`
    )
  })
})

/** Só as palavras, como [texto, início, fim]. */
function words(tokens: Token[]) {
  return tokens.filter((token) => token.isWord).map((token) => [token.text, token.start, token.end])
}

describe('Separação em palavras: inglês', () => {
  const en = getLanguageAdapter('en')

  it('separa palavras e guarda a posição de cada uma no texto original', () => {
    const text = 'Trust is built slowly.'
    const tokens = en.tokenize(text)

    expect(words(tokens)).toEqual([
      ['Trust', 0, 5],
      ['is', 6, 8],
      ['built', 9, 14],
      ['slowly', 15, 21],
    ])
    for (const token of tokens) {
      expect(text.slice(token.start, token.end)).toBe(token.text)
    }
  })

  it('mantém contrações inteiras, com apóstrofo reto ou curvo', () => {
    const tokens = en.tokenize("I don't think it’s fair, we'll see.")

    expect(words(tokens).map(([word]) => word)).toEqual([
      'I',
      "don't",
      'think',
      'it’s',
      'fair',
      "we'll",
      'see',
    ])
  })

  it('pontuação, números e apóstrofo na ponta não são palavra', () => {
    const tokens = en.tokenize('In 2024, the students’ "remote-first" plan failed!')

    expect(words(tokens).map(([word]) => word)).toEqual([
      'In',
      'the',
      'students',
      'remote-first',
      'plan',
      'failed',
    ])
  })

  it('os tokens cobrem o texto inteiro, sem perder nada', () => {
    const text = '  Hello —  world!\n\nNew line… ok? '
    const tokens = en.tokenize(text)

    expect(tokens.map((token) => token.text).join('')).toBe(text)
    expect(tokens[0]!.start).toBe(0)
    expect(tokens.at(-1)!.end).toBe(text.length)
  })

  it('normaliza maiúsculas e apóstrofo curvo para achar no dicionário', () => {
    expect(en.normalize('The')).toBe('the')
    expect(en.normalize('It’s')).toBe("it's")
    expect(en.normalize('  bus   stop ')).toBe('bus stop')
  })
})

describe('Separação em palavras: mandarim', () => {
  const zh = getLanguageAdapter('zh')

  afterEach(() => setChineseSegmenter(null))

  it('sem segmentador configurado, avisa em vez de adivinhar', () => {
    expect(() => zh.tokenize('我们')).toThrow(/Segmentador/)
  })

  it('usa o segmentador e acha a posição de cada pedaço', () => {
    setChineseSegmenter(() => ['我们', '去', '北京', '。'])
    const tokens = zh.tokenize('我们去北京。')

    expect(words(tokens)).toEqual([
      ['我们', 0, 2],
      ['去', 2, 3],
      ['北京', 3, 5],
    ])
    expect(tokens.at(-1)).toEqual({ text: '。', start: 5, end: 6, isWord: false })
  })

  it('só caractere chinês é palavra; número e letra latina ficam como texto', () => {
    setChineseSegmenter(() => ['我', '有', '3', '个', 'iPhone'])
    const tokens = zh.tokenize('我有3个iPhone')

    expect(words(tokens).map(([word]) => word)).toEqual(['我', '有', '个'])
  })

  it('pede ao dicionário para juntar tokens; o inglês não', () => {
    expect(zh.mergesWithDictionary).toBe(true)
    expect(getLanguageAdapter('en').mergesWithDictionary).toBe(false)
  })
})

describe('Frase de origem', () => {
  it('inglês: devolve a frase que contém a palavra, sem espaços nas pontas', () => {
    const en = getLanguageAdapter('en')
    const text = 'First sentence here. Trust is built slowly. Last one!'
    const start = text.indexOf('built')

    expect(sentenceAround(en, text, start, start + 5).text).toBe('Trust is built slowly.')
  })

  it('mandarim: corta no 。', () => {
    const zh = getLanguageAdapter('zh')
    const text = '我们去北京。他了解这个问题。'
    const start = text.indexOf('了解')
    const sentence = sentenceAround(zh, text, start, start + 2)

    expect(sentence.text).toBe('他了解这个问题。')
    expect(text.slice(sentence.start, sentence.end)).toBe(sentence.text)
  })

  it('um trecho que cruza frases leva as duas', () => {
    const en = getLanguageAdapter('en')
    const text = 'One here. Two there.'
    const start = text.indexOf('here')

    expect(sentenceAround(en, text, start, text.indexOf('Two') + 3).text).toBe(
      'One here. Two there.'
    )
  })

  it('as frases do texto: cada uma é a frase de uma palavra dela', () => {
    const en = getLanguageAdapter('en')
    const text = '  First one here.  Then — another!\n\n— \nLast line'
    const sentences = textSentences(en, text)

    expect(sentences.map(({ start, end }) => text.slice(start, end))).toEqual([
      'First one here.',
      'Then — another!',
      'Last line',
    ])
    for (const { start, end } of sentences) {
      expect(sentenceAround(en, text, start, start + 1)).toEqual({
        text: text.slice(start, end),
        start,
        end,
      })
    }
  })

  it('as frases do texto: mandarim, no 。', () => {
    const zh = getLanguageAdapter('zh')
    const text = '我们去北京。他了解这个问题。'
    expect(textSentences(zh, text)).toEqual([
      { start: 0, end: 6 },
      { start: 6, end: 14 },
    ])
  })
})

describe('Voz do navegador e gravações', () => {
  const voices = [
    { name: 'Microsoft Maria', lang: 'pt-BR' },
    { name: 'Microsoft Zira', lang: 'en-US' },
    { name: 'Google 粤語（香港）', lang: 'zh-HK' },
  ]

  it('sem voz chinesa (só português, inglês e cantonês), o mandarim fica sem voz', () => {
    expect(pickVoice(voices, getLanguageAdapter('zh'))).toBeNull()
    expect(pickVoice(voices, getLanguageAdapter('en'))?.name).toBe('Microsoft Zira')
  })

  it('escolhe a voz de mandarim pela ordem de preferência, aceitando zh_CN', () => {
    const withMandarin = [
      ...voices,
      { name: 'Microsoft Hanhan', lang: 'zh-TW' },
      { name: 'Microsoft Huihui', lang: 'zh_CN' },
    ]
    expect(pickVoice(withMandarin, getLanguageAdapter('zh'))?.name).toBe('Microsoft Huihui')
  })

  it('a gravação da palavra existe só onde o idioma tem gravações', () => {
    expect(getLanguageAdapter('zh').wordAudioPath('了解')).toBe('zh/cmn-了解.mp3')
    expect(getLanguageAdapter('zh').wordAudioPath('  ')).toBeNull()
    expect(getLanguageAdapter('en').wordAudioPath('trust')).toBeNull()
  })
})
