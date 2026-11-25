import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class DictionaryImportEn extends BaseCommand {
  static commandName = 'dictionary:import-en'
  static description =
    'Importa o inglês (CEFR-J + ipa-dict + wordfreq, em data/en) para o dicionário. Pode rodar de novo sem duplicar'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Pasta com as fontes (padrão: data/en)' })
  declare dir?: string

  async run() {
    const parser = await import('#services/dictionary/english_parser')
    const { default: DictionaryImporter } = await import('#services/dictionary/dictionary_importer')

    const dir = this.dir ? resolve(this.dir) : this.app.makePath('..', '..', 'data', 'en')
    const read = (...parts: string[]) => readFile(join(dir, ...parts), 'utf8')

    const cefr = [
      ...parser.parseCefrList(await read('cefrj', 'cefrj-vocabulary-profile-1.5.csv')),
      ...parser.parseCefrList(await read('cefrj', 'octanove-vocabulary-profile-c1c2-1.0.csv')),
    ]
    const ipa = parser.parseIpaDict(await read('ipa-dict', 'en_US.txt'))
    const frequency = parser.parseWordfreq(
      JSON.parse(await read('wordfreq', 'wordfreq-en-25000-log.json'))
    )

    const entries = parser.buildEnglishEntries(cefr, ipa, frequency)
    const summary = await new DictionaryImporter().import('en', 'cefrj', entries)

    this.logger.success(
      `Inglês: ${summary.lexemes} palavras e expressões, ${summary.readings} leituras (IPA)`
    )
  }
}
