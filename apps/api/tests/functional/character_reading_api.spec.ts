import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import type { CharReading, LanguageCode } from '@prosa/shared'
import Card from '#models/card'
import Lexeme from '#models/lexeme'
import LexemeReading from '#models/lexeme_reading'
import ReadingDoubt from '#models/reading_doubt'
import Sense from '#models/sense'
import type User from '#models/user'
import Clock, { FixedClock } from '#services/clock'
import { addFirmTranslation, createUser } from '#tests/helpers'

/**
 * O pinyin sobre o texto, caractere por caractere (VUL-46): ele some nos
 * caracteres que a pessoa sabe, e volta quando ela pede (o sinal de dúvida).
 */

const NOON = new Date('2026-03-10T15:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000

const data = (response: { body(): unknown }) => (response.body() as { data: any }).data

/** Uma palavra do dicionário com as leituras dadas (a primeira é a principal). */
async function word(term: string, ...readings: string[]) {
  const lexeme = await Lexeme.create({
    language: 'zh',
    term,
    sense: '',
    kind: 'word',
    level: null,
    frequencyRank: null,
    ownerUserId: null,
  })
  for (const [index, reading] of readings.entries()) {
    await LexemeReading.create({
      lexemeId: lexeme.id,
      language: 'zh',
      reading,
      isPrimary: index === 0,
    })
  }
  return lexeme
}

async function paste(client: ApiClient, user: User, body: string, language: LanguageCode = 'zh') {
  const response = await client
    .post('/sources')
    .json({ language, title: 'Texto', kind: 'texto', body })
    .loginAs(user)
  response.assertStatus(201)
  return data(response).textId as number
}

/** Um card do sentido da palavra; com `known`, é o "já sei". */
async function card(
  user: User,
  lexeme: Lexeme,
  { known = false, senseId = null as number | null } = {}
) {
  return Card.create({
    userId: user.id,
    lexemeId: lexeme.id,
    senseId,
    language: 'zh',
    example: null,
    helpReveals: 0,
    knownAt: known ? DateTime.fromJSDate(NOON) : null,
  })
}

/** Os caracteres do token `term` no texto aberto: "喜:xǐ:escondido"… */
async function charsOf(client: ApiClient, user: User, textId: number, term: string, nth = 0) {
  const view = data(await client.get(`/texts/${textId}`).loginAs(user))
  const token = view.tokens.filter((item: any) => item.text === term)[nth]
  return (token.chars as CharReading[]).map(
    (char) => `${char.char}:${char.reading}${char.hidden ? ':escondido' : ''}`
  )
}

/** O relógio do teste (o mesmo em toda resolução do container). */
let clock: FixedClock

/** A tradução firme, revista 10 dias antes do relógio do teste. */
async function firm(sense: Card, sentence?: string) {
  const translate = await addFirmTranslation(sense, sentence)
  translate.lastReview = DateTime.fromJSDate(NOON).minus({ days: 10 })
  translate.due = DateTime.fromJSDate(NOON).plus({ days: 1 })
  // o FSRS-7 pede as duas estabilidades e a dificuldade
  translate.stabilityFast = 10
  translate.difficulty = 5
  await translate.save()
  return translate
}

test.group('Pinyin sobre o texto (VUL-46)', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(() => {
    clock = new FixedClock(NOON)
    app.container.swap(Clock, () => clock)
    return () => app.container.restore(Clock)
  })

  test('sem nada sabido, todo caractere vem com a leitura do dicionário', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    await word('喜欢', 'xǐ huan')
    await word('你', 'nǐ')
    const textId = await paste(client, ana, '我喜欢你。')

    assert.deepEqual(await charsOf(client, ana, textId, '喜欢'), ['喜:xǐ', '欢:huan'])
    assert.deepEqual(await charsOf(client, ana, textId, '你'), ['你:nǐ'])
  })

  test('a palavra sabida ou com a tradução firme esconde os caracteres dela, na leitura dela', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const xihuan = await word('喜欢', 'xǐ huan')
    const huanying = await word('欢迎', 'huān yíng')
    const ni = await word('你', 'nǐ')
    const textId = await paste(client, ana, '我喜欢你。欢迎你。')

    await card(ana, xihuan, { known: true })
    // o 欢 de 欢迎 é huān, não huan: continua com pinyin
    assert.deepEqual(await charsOf(client, ana, textId, '喜欢'), [
      '喜:xǐ:escondido',
      '欢:huan:escondido',
    ])
    assert.deepEqual(await charsOf(client, ana, textId, '欢迎'), ['欢:huān', '迎:yíng'])

    // o card em estudo só esconde quando a tradução fica firme
    const studying = await card(ana, ni)
    assert.deepEqual(await charsOf(client, ana, textId, '你'), ['你:nǐ'])
    await firm(studying)
    assert.deepEqual(await charsOf(client, ana, textId, '你'), ['你:nǐ:escondido'])

    // o card arquivado não conta
    await card(ana, huanying, { known: true }).then((archived) =>
      archived.merge({ archivedAt: DateTime.fromJSDate(NOON) }).save()
    )
    assert.deepEqual(await charsOf(client, ana, textId, '欢迎'), ['欢:huān', '迎:yíng'])
  })

  test('o caractere de duas leituras só some na leitura que a pessoa sabe', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const xing = await word('行', 'xíng', 'háng')
    const walk = await Sense.create({
      lexemeId: xing.id,
      language: 'zh',
      reading: 'xíng',
      partOfSpeech: null,
      glossEn: 'to walk',
      glossPt: null,
      source: 'cc-cedict',
      sourceRef: 'xing-walk',
      position: 0,
      ownerUserId: null,
    })
    const textId = await paste(client, ana, '行。')
    const other = await paste(client, ana, '行。')

    // marcado no sentido "andar" (xíng) e "já sei": o caractere some ali
    const response = await client
      .post(`/texts/${textId}/marks`)
      .json({ charStart: 0, charEnd: 1 })
      .loginAs(ana)
    response.assertStatus(201)
    const occurrence = data(response).occurrence.id
    const sense = await client
      .put(`/occurrences/${occurrence}/sense`)
      .json({ senseId: walk.id })
      .loginAs(ana)
    sense.assertStatus(200)
    const known = await client
      .put(`/occurrences/${occurrence}/known`)
      .json({ known: true })
      .loginAs(ana)
    known.assertStatus(200)
    assert.deepEqual(await charsOf(client, ana, textId, '行'), ['行:xíng:escondido'])

    // sem marca, o texto não diz em que leitura está (xíng ou háng): na dúvida, mostra
    assert.deepEqual(await charsOf(client, ana, other, '行'), ['行:xíng'])
  })

  test('a palavra que o dicionário não tem fica com a leitura de cada caractere, sem esconder', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const xi = await word('喜', 'xǐ')
    await word('宝', 'bǎo')
    await card(ana, xi, { known: true })
    const textId = await paste(client, ana, '喜宝')

    // 喜宝 não está no dicionário: o segmentador corta em 喜 + 宝, que estão
    const view = data(await client.get(`/texts/${textId}`).loginAs(ana))
    const chars = view.tokens.flatMap((token: any) => token.chars ?? [])
    assert.deepEqual(
      chars.map((char: CharReading) => [char.char, char.reading]),
      [
        ['喜', 'xǐ'],
        ['宝', 'bǎo'],
      ]
    )
  })

  test('o texto em inglês não traz leitura por caractere', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const textId = await paste(client, ana, 'I like tea.', 'en')
    const view = data(await client.get(`/texts/${textId}`).loginAs(ana))
    assert.isTrue(view.tokens.every((token: any) => token.chars === undefined))
  })

  test('os caracteres sabidos do usuário A não escondem o pinyin do usuário B', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const xihuan = await word('喜欢', 'xǐ huan')
    const anaText = await paste(client, ana, '我喜欢你。')
    const biaText = await paste(client, bia, '我喜欢你。')
    await card(ana, xihuan, { known: true })

    assert.deepEqual(await charsOf(client, ana, anaText, '喜欢'), [
      '喜:xǐ:escondido',
      '欢:huan:escondido',
    ])
    assert.deepEqual(await charsOf(client, bia, biaText, '喜欢'), ['喜:xǐ', '欢:huan'])
    // e a Bia não abre o texto da Ana
    const other = await client.get(`/texts/${anaText}`).loginAs(bia)
    other.assertStatus(404)
  })

  test('pedir a leitura de um caractere sabido o mostra por alguns dias', async ({
    client,
    assert,
  }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const xihuan = await word('喜欢', 'xǐ huan')
    const anaText = await paste(client, ana, '我喜欢你。')
    const biaText = await paste(client, bia, '我喜欢你。')
    await card(ana, xihuan, { known: true })
    await card(bia, xihuan, { known: true })

    const response = await client
      .post('/reading-doubts')
      .json({ language: 'zh', characters: [{ character: '喜', reading: 'xǐ' }] })
      .loginAs(ana)
    response.assertStatus(204)

    // só o 喜 volta, e só para a Ana
    assert.deepEqual(await charsOf(client, ana, anaText, '喜欢'), ['喜:xǐ', '欢:huan:escondido'])
    assert.deepEqual(await charsOf(client, bia, biaText, '喜欢'), [
      '喜:xǐ:escondido',
      '欢:huan:escondido',
    ])

    // pedir de novo só estica o prazo
    await client
      .post('/reading-doubts')
      .json({ language: 'zh', characters: [{ character: '喜', reading: 'Xǐ' }] })
      .loginAs(ana)
    assert.lengthOf(await ReadingDoubt.all(), 1)

    // passados os dias, o caractere volta a ficar sem pinyin
    clock.advance(8 * DAY_MS)
    assert.deepEqual(await charsOf(client, ana, anaText, '喜欢'), [
      '喜:xǐ:escondido',
      '欢:huan:escondido',
    ])
  })

  test('uma revisão boa da palavra tira a dúvida', async ({ client, assert }) => {
    const ana = await createUser('ana@prosa.test')
    const bia = await createUser('bia@prosa.test')
    const xihuan = await word('喜欢', 'xǐ huan')
    const textId = await paste(client, ana, '我喜欢你。')
    const studying = await card(ana, xihuan)
    const translate = await firm(studying)

    for (const user of [ana, bia]) {
      await client
        .post('/reading-doubts')
        .json({ language: 'zh', characters: [{ character: '欢', reading: 'huan' }] })
        .loginAs(user)
    }
    assert.deepEqual(await charsOf(client, ana, textId, '喜欢'), ['喜:xǐ:escondido', '欢:huan'])

    // com ajuda não é revisão boa: a dúvida fica
    const helped = await client
      .post(`/review/cards/${translate.id}/answer`)
      .json({ answer: 'limpo', helpUsed: true })
      .loginAs(ana)
    helped.assertStatus(200)
    assert.deepEqual(await charsOf(client, ana, textId, '喜欢'), ['喜:xǐ:escondido', '欢:huan'])

    // estabiliza de novo para a tradução continuar firme e responde limpo
    await firm(studying, 'Outra frase.')
    const clean = await client
      .post(`/review/cards/${translate.id}/answer`)
      .json({ answer: 'limpo' })
      .loginAs(ana)
    clean.assertStatus(200)
    assert.deepEqual(await charsOf(client, ana, textId, '喜欢'), [
      '喜:xǐ:escondido',
      '欢:huan:escondido',
    ])
    // a dúvida da Bia não é da Ana: continua
    const left = await ReadingDoubt.query().where('user_id', bia.id)
    assert.lengthOf(left, 1)
  })

  test('o pedido de dúvida é conferido', async ({ client }) => {
    const ana = await createUser('ana@prosa.test')
    const twoChars = await client
      .post('/reading-doubts')
      .json({ language: 'zh', characters: [{ character: '喜欢', reading: 'xǐ' }] })
      .loginAs(ana)
    twoChars.assertStatus(422)
    const empty = await client
      .post('/reading-doubts')
      .json({ language: 'zh', characters: [] })
      .loginAs(ana)
    empty.assertStatus(422)
    const anonymous = await client
      .post('/reading-doubts')
      .json({ language: 'zh', characters: [{ character: '喜', reading: 'xǐ' }] })
    anonymous.assertStatus(401)
  })
})
