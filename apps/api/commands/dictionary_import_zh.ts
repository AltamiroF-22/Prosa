import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class DictionaryImportZh extends BaseCommand {
  static commandName = 'dictionary:import-zh'
  static description =
    'Importa o vocabulário do HSK 3.0, níveis 1 a 7–9 (data/zh/hsk), para o dicionário. Pode rodar de novo sem duplicar'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Arquivo complete.json (padrão: data/zh/hsk/complete.json)' })
  declare file?: string

  @flags.number({ description: 'Último nível do HSK 3.0 a importar (7 = o bloco 7–9)', default: 7 })
  declare maxLevel: number

  async run() {
    const { parseHsk } = await import('#services/dictionary/hsk_parser')
    const { default: DictionaryImporter } = await import('#services/dictionary/dictionary_importer')

    if (!Number.isInteger(this.maxLevel) || this.maxLevel < 1 || this.maxLevel > 7) {
      this.logger.error('--max-level deve ser um número inteiro de 1 a 7 (o 7 cobre 7–9).')
      this.exitCode = 1
      return
    }

    const file = this.file
      ? resolve(this.file)
      : this.app.makePath('..', '..', 'data', 'zh', 'hsk', 'complete.json')

    const entries = parseHsk(JSON.parse(await readFile(file, 'utf8')), this.maxLevel)
    const summary = await new DictionaryImporter().import('zh', 'cc-cedict', entries)

    this.logger.success(
      `Mandarim (HSK 3.0, níveis 1 a ${this.maxLevel === 7 ? '7–9' : this.maxLevel}): ${summary.lexemes} palavras, ` +
        `${summary.readings} leituras, ${summary.glosses} significados`
    )
  }
}
