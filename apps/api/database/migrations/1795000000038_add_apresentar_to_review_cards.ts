import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * O primeiro contato com a frase nova (VUL-52): um card a mais da nota,
 * `apresentar`, antes de qualquer outro. Não usa o FSRS (feito uma vez, não
 * volta); a fila só o mostra com o andaime `primeiro_contato` ligado e
 * enquanto a frase não começou.
 *
 * Toda nota nasce com ele (quem decide se aparece é a fila, pelo andaime de
 * agora). As notas que ainda não começaram ganham o dele aqui.
 */
const INSTRUCTION = 'Leia, ouça e copie a frase'

export default class extends BaseSchema {
  async up() {
    this.schema.raw('ALTER TABLE review_cards DROP CONSTRAINT review_cards_kind_check')
    this.schema.raw(
      "ALTER TABLE review_cards ADD CONSTRAINT review_cards_kind_check CHECK (kind in ('traduzir', 'mudanca', 'criar', 'apresentar'))"
    )
    this.defer(async (db) => {
      await db.rawQuery(
        `INSERT INTO review_cards
           (user_id, language, note_id, kind, change, position, instruction, prompt, reference, due, state, created_at)
         SELECT notes.user_id, notes.language, notes.id, 'apresentar', NULL, -1, ?, notes.sentence, notes.sentence, now(), 0, now()
           FROM notes
          WHERE notes.started_at IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM review_cards WHERE review_cards.note_id = notes.id AND review_cards.kind = 'apresentar'
            )`,
        [INSTRUCTION]
      )
    })
  }

  async down() {
    this.defer(async (db) => {
      await db.from('review_cards').where('kind', 'apresentar').delete()
    })
    this.schema.raw('ALTER TABLE review_cards DROP CONSTRAINT review_cards_kind_check')
    this.schema.raw(
      "ALTER TABLE review_cards ADD CONSTRAINT review_cards_kind_check CHECK (kind in ('traduzir', 'mudanca', 'criar'))"
    )
  }
}
