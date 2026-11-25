import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class DictionaryImportEnDefinitions extends BaseCommand {
  static commandName = 'dictionary:import-en-definitions'
  static description =
    'Importa as definições em inglês do Open English WordNet (data/en/oewn) para as palavras do dicionário. Pode rodar de novo sem duplicar'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Zip do WordNet em JSON (padrão: data/en/oewn/…-json.zip)' })
  declare file?: string

  @flags.number({ description: 'Quantas definições por palavra', default: 3 })
  declare max: number

  async run() {
    const { readWordnetZip, definitionsFor } = await import('#services/dictionary/wordnet_parser')
    const { default: DictionaryImporter } = await import('#services/dictionary/dictionary_importer')

    if (!Number.isInteger(this.max) || this.max < 1 || this.max > 10) {
      this.logger.error('--max deve ser um número inteiro de 1 a 10.')
      this.exitCode = 1
      return
    }

    const file = this.file
      ? resolve(this.file)
      : this.app.makePath('..', '..', 'data', 'en', 'oewn', 'english-wordnet-2025-json.zip')

    const wordnet = readWordnetZip(await readFile(file))
    const summary = await new DictionaryImporter().replaceGlosses('en', 'oewn', 'en', (term) =>
      definitionsFor(wordnet, term, this.max)
    )

    this.logger.success(
      `Inglês: ${summary.glosses} definições do WordNet para ${summary.lexemes} palavras`
    )
  }
}
