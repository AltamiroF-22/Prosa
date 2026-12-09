import { BaseSchema } from '@adonisjs/lucid/schema'
import { REVIEW_CARD_KINDS, SENTENCE_CHANGES } from '@prosa/shared'

const list = (values: readonly string[]) => values.map((value) => `'${value}'`).join(', ')

/**
 * Uma frase, vários cards (VUL-30).
 *
 * - `notes`: uma frase marcada num sentido (o card do sentido + a frase).
 *   Duas palavras marcadas na mesma frase dão duas notas.
 * - `review_cards`: os cards da nota, um por coisa a treinar (traduzir, cada
 *   mudança, criar), cada um com o próprio estado do FSRS. O enunciado e a
 *   referência ficam guardados: a revisão não chama a IA.
 * - `attempts` passa a ser de um card da frase.
 * - `cards` (o card do sentido) fica para o leitor, o baralho e o "já sei":
 *   perde o degrau e o FSRS, que agora são dos cards da frase.
 * - `exercises` (o exercício gerado na hora da revisão) sai.
 *
 * Ainda não há produção: as tentativas antigas (do card do sentido) saem.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('notes', (table) => {
      table.increments('id').notNullable()
      table
        .integer('user_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table.string('language', 8).notNullable()
      // o card do sentido: a nota é (frase, sentido)
      table
        .integer('card_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('cards')
        .onDelete('CASCADE')
      // a marca de onde a frase veio (some se a marca é desfeita)
      table
        .integer('occurrence_id')
        .nullable()
        .unsigned()
        .references('id')
        .inTable('occurrences')
        .onDelete('SET NULL')
      table.text('sentence').notNullable()
      // a palavra como aparece na frase ("Although", não "although")
      table.string('term', 200).notNullable()
      table.text('translation_pt').nullable()
      // gerando: esperando a IA escrever os cards; pronta; sem_ia: a IA não
      // estava disponível ou falhou (a nota fica só com o card de criar)
      table.string('status', 16).notNullable()
      table.smallint('generation_attempts').notNullable().defaultTo(0)
      // a primeira resposta a um card da nota: o limite de novas conta frases
      table.timestamp('started_at').nullable()
      table.timestamp('archived_at').nullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.index(['user_id', 'language', 'started_at'])
      table.check("?? in ('gerando', 'pronta', 'sem_ia')", ['status'], 'notes_status_check')
    })
    this.schema.raw(
      'CREATE UNIQUE INDEX notes_card_sentence_unique ON notes (card_id, md5(sentence))'
    )
    this.schema.raw("CREATE INDEX notes_generating ON notes (user_id) WHERE status = 'gerando'")

    this.schema.createTable('review_cards', (table) => {
      table.increments('id').notNullable()
      table
        .integer('user_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table.string('language', 8).notNullable()
      table
        .integer('note_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('notes')
        .onDelete('CASCADE')
      table.string('kind', 16).notNullable()
      table.string('change', 24).nullable()
      // a ordem dos cards dentro da nota (traduzir, as mudanças, criar)
      table.smallint('position').notNullable()
      table.string('instruction', 200).notNullable()
      table.text('prompt').notNullable()
      table.text('reference').nullable()

      // Estado do FSRS (ts-fsrs 6, modelo FSRS-7)
      table.timestamp('due').notNullable()
      table.double('stability').notNullable().defaultTo(0)
      table.double('stability_fast').notNullable().defaultTo(0)
      table.double('difficulty').notNullable().defaultTo(0)
      table.integer('reps').notNullable().defaultTo(0)
      table.integer('lapses').notNullable().defaultTo(0)
      // 0 New, 1 Learning, 2 Review, 3 Relearning
      table.smallint('state').notNullable().defaultTo(0)
      table.string('schedule_status', 16).notNullable().defaultTo('new')
      table.double('scheduled_days').notNullable().defaultTo(0)
      table.integer('learning_step').notNullable().defaultTo(0)
      table.timestamp('last_review').nullable()
      // Quantas vezes a pessoa respondeu com ajuda
      table.integer('help_reveals').notNullable().defaultTo(0)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.index(['user_id', 'language', 'due'])
      table.index(['note_id'])
      table.check('?? between 0 and 3', ['state'], 'review_cards_state_check')
      table.check(`?? in (${list(REVIEW_CARD_KINDS)})`, ['kind'], 'review_cards_kind_check')
      table.check(
        `?? is null or ?? in (${list(SENTENCE_CHANGES)})`,
        ['change', 'change'],
        'review_cards_change_check'
      )
    })
    // um card de cada coisa por nota (traduzir e criar têm change nulo)
    this.schema.raw(
      'CREATE UNIQUE INDEX review_cards_note_kind_unique ON review_cards (note_id, kind, change) NULLS NOT DISTINCT'
    )

    this.schema.dropTable('exercises')

    this.defer(async (db) => {
      await db.from('attempts').delete()
    })
    this.schema.alterTable('attempts', (table) => {
      table.dropIndex(['card_id'])
      table.dropColumn('card_id')
      table.dropColumn('step_before')
      table.dropColumn('step_after')
      table
        .integer('review_card_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('review_cards')
        .onDelete('CASCADE')
      table.index(['review_card_id'])
    })

    this.schema.alterTable('cards', (table) => {
      table.dropChecks(['cards_step_check', 'cards_state_check'])
      table.dropIndex(['user_id', 'language', 'due'])
      table.dropColumns(
        'step',
        'due',
        'stability',
        'stability_fast',
        'difficulty',
        'reps',
        'lapses',
        'state',
        'schedule_status',
        'scheduled_days',
        'learning_step',
        'last_review'
      )
    })
  }

  async down() {
    this.schema.alterTable('cards', (table) => {
      table.smallint('step').notNullable().defaultTo(1)
      table.timestamp('due').notNullable().defaultTo(this.now())
      table.double('stability').notNullable().defaultTo(0)
      table.double('stability_fast').notNullable().defaultTo(0)
      table.double('difficulty').notNullable().defaultTo(0)
      table.integer('reps').notNullable().defaultTo(0)
      table.integer('lapses').notNullable().defaultTo(0)
      table.smallint('state').notNullable().defaultTo(0)
      table.string('schedule_status', 16).notNullable().defaultTo('new')
      table.double('scheduled_days').notNullable().defaultTo(0)
      table.integer('learning_step').notNullable().defaultTo(0)
      table.timestamp('last_review').nullable()
      table.index(['user_id', 'language', 'due'])
    })
    this.schema.raw(
      'ALTER TABLE cards ADD CONSTRAINT cards_step_check CHECK (step between 1 and 6)'
    )
    this.schema.raw(
      'ALTER TABLE cards ADD CONSTRAINT cards_state_check CHECK (state between 0 and 3)'
    )

    this.defer(async (db) => {
      await db.from('attempts').delete()
    })
    this.schema.alterTable('attempts', (table) => {
      table.dropIndex(['review_card_id'])
      table.dropColumn('review_card_id')
      table
        .integer('card_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('cards')
        .onDelete('CASCADE')
      table.smallint('step_before').notNullable()
      table.smallint('step_after').notNullable()
      table.index(['card_id'])
    })

    this.schema.createTable('exercises', (table) => {
      table.increments('id').notNullable()
      table
        .integer('user_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table.string('language', 8).notNullable()
      table
        .integer('card_id')
        .notNullable()
        .unsigned()
        .references('id')
        .inTable('cards')
        .onDelete('CASCADE')
      table.smallint('step').notNullable()
      table.string('kind', 16).notNullable()
      table.string('instruction', 120).notNullable()
      table.text('prompt').notNullable()
      table.text('reference').nullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('used_at').nullable()
      table.index(['card_id', 'step'])
      table.check("?? in ('traducao', 'transformacao')", ['kind'], 'exercises_kind_check')
    })

    this.schema.dropTable('review_cards')
    this.schema.dropTable('notes')
  }
}
