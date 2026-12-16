import { BaseCommand, args, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { MAX_GLOSS_PT_CHARS } from '#services/ai/sense_gloss'

/**
 * O admin corrige o significado em português de um sentido (VUL-45). O que
 * ele escreve fica `gloss_pt_source = 'admin'`, e a IA nunca sobrescreve.
 * Com --clear, o sentido volta a ficar sem português: a IA gera de novo na
 * próxima vez que alguém precisar.
 */
export default class SensesGlossPt extends BaseCommand {
  static commandName = 'senses:gloss-pt'
  static description = 'Mostra, corrige ou apaga o significado em português de um sentido'

  static options: CommandOptions = {
    startApp: true,
  }

  @args.string({ description: 'O id do sentido' })
  declare senseId: string

  @args.string({ description: 'O significado em português', required: false })
  declare text?: string

  @flags.boolean({ description: 'Apaga o significado (a IA gera de novo quando alguém precisar)' })
  declare clear: boolean

  async run() {
    const { default: Sense } = await import('#models/sense')
    const { default: Lexeme } = await import('#models/lexeme')

    const id = Number(this.senseId)
    const sense = Number.isInteger(id) && id > 0 ? await Sense.find(id) : null
    if (!sense) {
      this.logger.error(`Nenhum sentido com o id ${this.senseId}.`)
      this.exitCode = 1
      return
    }
    const lexeme = await Lexeme.findOrFail(sense.lexemeId)
    const label = `${lexeme.term} (${sense.glossEn ?? 'sem inglês'})`

    if (this.clear) {
      if (!sense.glossEn) {
        this.logger.error('Este sentido só tem o português: não dá para apagar.')
        this.exitCode = 1
        return
      }
      sense.glossPt = null
      sense.glossPtSource = null
      await sense.save()
      this.logger.success(`Apagado o português de ${label}.`)
      return
    }

    const text = this.text?.trim()
    if (!text) {
      const origin = sense.glossPtSource ? ` [${sense.glossPtSource}]` : ''
      this.logger.info(`${label}: ${sense.glossPt ?? 'sem português'}${origin}`)
      return
    }
    if (text.length > MAX_GLOSS_PT_CHARS || /[\r\n]/.test(text)) {
      this.logger.error(`O significado tem uma linha só, de até ${MAX_GLOSS_PT_CHARS} letras.`)
      this.exitCode = 1
      return
    }

    sense.glossPt = text
    sense.glossPtSource = 'admin'
    await sense.save()
    this.logger.success(`${label}: ${text} [admin]`)
  }
}
