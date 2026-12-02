import { readFile } from 'node:fs/promises'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class DictionaryImportSenses extends BaseCommand {
  static commandName = 'dictionary:import-senses'
  static description =
    'Importa os sentidos das palavras do dicionário: CC-CEDICT (dentro do HSK) no mandarim e WordNet no inglês. Pode rodar de novo sem duplicar'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.number({ description: 'Último nível do HSK 3.0 (7 = o bloco 7–9)', default: 7 })
  declare maxLevel: number

  async run() {
    const { parseHskSenses } = await import('#services/dictionary/hsk_parser')
    const { readWordnetZip, sensesFor } = await import('#services/dictionary/wordnet_parser')
    const { default: DictionaryImporter } = await import('#services/dictionary/dictionary_importer')
    const importer = new DictionaryImporter()

    const hsk = parseHskSenses(
      JSON.parse(
        await readFile(this.app.makePath('..', '..', 'data', 'zh', 'hsk', 'complete.json'), 'utf8')
      ),
      this.maxLevel
    )
    const zh = await importer.replaceSenses('zh', 'cc-cedict', (term) => hsk.get(term) ?? [])
    this.logger.success(
      `Mandarim: ${zh.senses} sentidos para ${zh.lexemes} palavras (${zh.removed} removidos)`
    )

    const wordnet = readWordnetZip(
      await readFile(
        this.app.makePath('..', '..', 'data', 'en', 'oewn', 'english-wordnet-2025-json.zip')
      )
    )
    const en = await importer.replaceSenses('en', 'oewn', (term) =>
      sensesFor(wordnet, term).map((sense) => ({ ...sense, reading: null }))
    )
    this.logger.success(
      `Inglês: ${en.senses} sentidos para ${en.lexemes} palavras (${en.removed} removidos)`
    )
  }
}
