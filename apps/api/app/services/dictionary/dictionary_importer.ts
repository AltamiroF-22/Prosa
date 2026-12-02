import db from '@adonisjs/lucid/services/db'
import type { GlossLang, LanguageCode, LexemeKind } from '@prosa/shared'

/** Uma entrada do dicionário já normalizada, pronta para gravar. */
export interface DictionaryEntry {
  term: string
  sense?: string
  kind: LexemeKind
  level: string | null
  frequencyRank: number | null
  /** Na ordem de preferência: a primeira é a principal. */
  readings: string[]
  glosses: { lang: GlossLang; definition: string }[]
}

export interface ImportSummary {
  lexemes: number
  readings: number
  glosses: number
}

const CHUNK = 500

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

/**
 * Grava entradas no dicionário compartilhado de forma idempotente: rodar
 * a mesma importação duas vezes deixa o banco igual.
 *
 * - lexemes: upsert por (language, term, sense);
 * - leituras dos lexemas importados: substituídas pelas do arquivo;
 * - significados: só os desta `source` são substituídos; os de outras
 *   fontes (ex.: traduções em português feitas depois) ficam intactos.
 *
 * Tudo numa transação: ou a importação entra inteira, ou nada muda.
 */
export default class DictionaryImporter {
  async import(
    language: LanguageCode,
    source: string,
    entries: DictionaryEntry[]
  ): Promise<ImportSummary> {
    const now = new Date()

    return db.transaction(async (trx) => {
      const idByKey = new Map<string, number>()
      const key = (term: string, sense: string) => `${term}\u0000${sense}`

      for (const part of chunks(entries)) {
        const insert = trx
          .table('lexemes')
          .insert(
            part.map((entry) => ({
              language,
              term: entry.term,
              sense: entry.sense ?? '',
              kind: entry.kind,
              level: entry.level,
              frequency_rank: entry.frequencyRank,
              created_at: now,
              updated_at: now,
            }))
          )
          .toSQL()

        // O alvo do conflito é o índice único parcial do dicionário
        // compartilhado (owner_user_id nulo); o knex não sabe escrever o
        // WHERE do índice, então ele vai à mão.
        const result = await trx.rawQuery(
          `${insert.sql} ON CONFLICT (language, term, sense) WHERE owner_user_id IS NULL
           DO UPDATE SET kind = EXCLUDED.kind, level = EXCLUDED.level,
             frequency_rank = EXCLUDED.frequency_rank, updated_at = EXCLUDED.updated_at
           RETURNING id, term, sense`,
          insert.bindings as any[]
        )

        for (const row of result.rows as { id: number; term: string; sense: string }[]) {
          idByKey.set(key(row.term, row.sense), row.id)
        }
      }

      const lexemeIds = [...idByKey.values()]
      for (const ids of chunks(lexemeIds)) {
        await trx.from('lexeme_readings').whereIn('lexeme_id', ids).delete()
        await trx.from('glosses').whereIn('lexeme_id', ids).where('source', source).delete()
      }

      const readings = entries.flatMap((entry) => {
        const lexemeId = idByKey.get(key(entry.term, entry.sense ?? ''))!
        return [...new Set(entry.readings)].map((reading, index) => ({
          lexeme_id: lexemeId,
          language,
          reading,
          is_primary: index === 0,
          created_at: now,
          updated_at: now,
        }))
      })

      const glosses = entries.flatMap((entry) => {
        const lexemeId = idByKey.get(key(entry.term, entry.sense ?? ''))!
        return entry.glosses.map((gloss) => ({
          lexeme_id: lexemeId,
          language,
          lang: gloss.lang,
          definition: gloss.definition,
          source,
          created_at: now,
          updated_at: now,
        }))
      })

      for (const part of chunks(readings)) {
        await trx.table('lexeme_readings').insert(part)
      }
      for (const part of chunks(glosses)) {
        await trx.table('glosses').insert(part)
      }

      return { lexemes: lexemeIds.length, readings: readings.length, glosses: glosses.length }
    })
  }

  /**
   * Os sentidos de uma fonte para os lexemas do dicionário compartilhado,
   * um por linha do arquivo. Idempotente:
   * - upsert por (lexema, fonte, source_ref): o id do sentido não muda, e os
   *   cards que apontam para ele continuam apontando;
   * - sentido que saiu do arquivo é apagado só se nenhum card ou
   *   ocorrência usa; senão fica (com o texto da última importação).
   * Lexema que não está no dicionário é ignorado, e sentidos criados pela
   * IA para um usuário (owner_user_id) nunca são tocados.
   */
  async replaceSenses(
    language: LanguageCode,
    source: 'cc-cedict' | 'oewn',
    sensesFor: (term: string) => {
      reading: string | null
      partOfSpeech: string | null
      glossEn: string
      sourceRef: string
    }[]
  ): Promise<{ lexemes: number; senses: number; removed: number }> {
    const now = new Date()

    return db.transaction(async (trx) => {
      const lexemes: { id: number; term: string }[] = await trx
        .from('lexemes')
        .where('language', language)
        .whereNull('owner_user_id')
        .select('id', 'term')

      const rows = lexemes.flatMap((lexeme) =>
        sensesFor(lexeme.term).map((sense, position) => ({
          lexeme_id: lexeme.id,
          language,
          reading: sense.reading,
          part_of_speech: sense.partOfSpeech,
          gloss_en: sense.glossEn,
          source,
          source_ref: sense.sourceRef,
          position,
          created_at: now,
          updated_at: now,
        }))
      )

      for (const part of chunks(rows)) {
        const insert = trx.table('senses').insert(part).toSQL()
        // alvo do conflito: o índice parcial do dicionário (owner_user_id nulo)
        await trx.rawQuery(
          `${insert.sql} ON CONFLICT (lexeme_id, source, source_ref) WHERE owner_user_id IS NULL
           DO UPDATE SET reading = EXCLUDED.reading, part_of_speech = EXCLUDED.part_of_speech,
             gloss_en = EXCLUDED.gloss_en, position = EXCLUDED.position,
             updated_at = EXCLUDED.updated_at`,
          insert.bindings as any[]
        )
      }

      // o que não veio nesta importação (updated_at antigo) e ninguém usa
      const removed = await trx
        .from('senses')
        .where({ language, source })
        .whereNull('owner_user_id')
        .where('updated_at', '<', now)
        .whereNotExists((query) => query.from('cards').whereRaw('cards.sense_id = senses.id'))
        .whereNotExists((query) =>
          query.from('occurrences').whereRaw('occurrences.sense_id = senses.id')
        )
        .delete()

      return {
        lexemes: new Set(rows.map((row) => row.lexeme_id)).size,
        senses: rows.length,
        removed: Number(removed),
      }
    })
  }

  /**
   * Significados de uma fonte para lexemas que já existem no dicionário
   * compartilhado (ex.: definições do WordNet para as palavras do CEFR-J).
   * Idempotente: só os significados desta `source` são substituídos, e
   * lexema que não está no dicionário é ignorado (nada é criado).
   */
  async replaceGlosses(
    language: LanguageCode,
    source: string,
    lang: GlossLang,
    definitionsFor: (term: string) => string[]
  ): Promise<{ lexemes: number; glosses: number }> {
    const now = new Date()

    return db.transaction(async (trx) => {
      const lexemes: { id: number; term: string }[] = await trx
        .from('lexemes')
        .where('language', language)
        .whereNull('owner_user_id')
        .select('id', 'term')

      const rows = lexemes.flatMap((lexeme) =>
        definitionsFor(lexeme.term).map((definition) => ({
          lexeme_id: lexeme.id,
          language,
          lang,
          definition,
          source,
          created_at: now,
          updated_at: now,
        }))
      )

      await trx
        .from('glosses')
        .where({ language, source, lang })
        .whereIn(
          'lexeme_id',
          trx.from('lexemes').where('language', language).whereNull('owner_user_id').select('id')
        )
        .delete()
      for (const part of chunks(rows)) {
        await trx.table('glosses').insert(part)
      }

      return { lexemes: new Set(rows.map((row) => row.lexeme_id)).size, glosses: rows.length }
    })
  }
}
