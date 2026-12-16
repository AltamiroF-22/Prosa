import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import {
  READING_DOUBT_DAYS,
  characterKey,
  getLanguageAdapter,
  type LanguageCode,
} from '@prosa/shared'
import Card from '#models/card'
import ReadingDoubt from '#models/reading_doubt'
import type { Owner } from '#models/mixins/owned_by_user'
import Clock from '#services/clock'

const DAY_MS = 24 * 60 * 60 * 1000

/** Um caractere numa leitura, como o leitor pede. */
export interface CharacterInReading {
  character: string
  reading: string
}

/**
 * As leituras que a pessoa estuda num card do sentido: a do sentido, se ele
 * tem; senão a do dicionário, quando a palavra só tem uma (sem saber o
 * sentido, uma palavra de duas leituras não diz qual é a sabida).
 */
export function cardReadings(card: Card): string[] {
  const senseReading = card.senseId ? card.sense?.reading : null
  if (senseReading) return [senseReading]
  const readings = card.lexeme?.readings ?? []
  return readings.length === 1 ? [readings[0].reading] : []
}

/**
 * O sinal de dúvida do pinyin sobre o texto (VUL-46). Pedir a leitura de um
 * caractere sabido (tocar na palavra) faz ela voltar a aparecer por
 * READING_DOUBT_DAYS dias, ou até a próxima revisão boa de uma palavra com
 * ele. Ver o pinyin nunca conta como ajuda nem muda a data.
 */
@inject()
export default class ReadingDoubtService {
  constructor(private clock: Clock) {}

  /** As dúvidas que ainda valem, como chaves de `characterKey`. */
  async active(user: Owner, language: LanguageCode): Promise<string[]> {
    const doubts = await ReadingDoubt.ownedBy(user)
      .where('reading_doubts.language', language)
      .where('reading_doubts.until', '>', this.clock.now())
    return doubts.map((doubt) => characterKey(doubt.character, doubt.reading))
  }

  /** Registra (ou estica) a dúvida de cada caractere pedido. */
  async doubt(user: Owner, language: LanguageCode, characters: CharacterInReading[]) {
    if (!getLanguageAdapter(language).readingByCharacter || characters.length === 0) return
    const now = this.clock.now()
    const until = new Date(now.getTime() + READING_DOUBT_DAYS * DAY_MS)
    const rows = new Map(
      characters.map(({ character, reading }) => {
        const row = {
          user_id: user.id,
          language,
          character: character.normalize('NFC'),
          reading: reading.normalize('NFC').toLowerCase(),
          until,
          created_at: now,
          updated_at: now,
        }
        return [characterKey(row.character, row.reading), row]
      })
    )
    await db
      .table('reading_doubts')
      .insert([...rows.values()])
      .onConflict(['user_id', 'language', 'character', 'reading'])
      .merge(['until', 'updated_at'])
  }

  /**
   * Uma revisão boa de uma palavra (o card do sentido `cardId`) tira a
   * dúvida dos caracteres dela, na leitura dela.
   */
  async clearForCard(user: Owner, cardId: number) {
    const card = await Card.ownedBy(user)
      .where('cards.id', cardId)
      .preload('sense')
      .preload('lexeme', (lexeme) => lexeme.preload('readings'))
      .first()
    if (!card) return
    const adapter = getLanguageAdapter(card.language)
    if (!adapter.readingByCharacter) return

    const pairs: CharacterInReading[] = []
    for (const reading of cardReadings(card)) {
      const syllables = adapter.splitReading(card.lexeme.term, reading)
      if (!syllables) continue
      Array.from(card.lexeme.term.normalize('NFC')).forEach((character, index) => {
        pairs.push({ character, reading: syllables[index].normalize('NFC').toLowerCase() })
      })
    }
    if (pairs.length === 0) return

    await ReadingDoubt.ownedBy(user)
      .where('reading_doubts.language', card.language)
      .where((query) => {
        for (const pair of pairs) {
          query.orWhere((one) =>
            one.where('character', pair.character).where('reading', pair.reading)
          )
        }
      })
      .delete()
  }
}
