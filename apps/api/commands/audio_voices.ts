import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/** Sotaques aceitos por idioma: no mandarim, só o padrão da China continental. */
const ACCENTS: Record<string, readonly string[]> = {
  zh: ['standard', 'beijing mandarin'],
  en: ['american', 'standard'],
}

interface SharedVoice {
  voice_id: string
  public_owner_id: string
  name: string
  gender?: string
  age?: string
  accent?: string
  language?: string
  descriptive?: string
  use_case?: string
  description?: string
  preview_url?: string
  usage_character_count_1y?: number
  free_users_allowed?: boolean
}

/**
 * Lista vozes da biblioteca da ElevenLabs (para a voz padrão de
 * config/audio.ts, ou para adicionar à conta e escolher em Configurações):
 * nativas do idioma, separadas por gênero, das mais usadas para as menos. Usa a chave do app (ELEVENLABS_API_KEY) ou --key.
 * Só lê; não muda nada na conta nem no banco.
 */
export default class AudioVoices extends BaseCommand {
  static commandName = 'audio:voices'
  static description = 'Lista vozes nativas da biblioteca da ElevenLabs para um idioma'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Idioma: en ou zh', default: 'zh' })
  declare language: string

  @flags.number({ description: 'Quantas vozes por gênero', default: 6 })
  declare limit: number

  @flags.string({ description: 'Chave da ElevenLabs (padrão: ELEVENLABS_API_KEY do .env)' })
  declare key?: string

  async run() {
    const { default: env } = await import('#start/env')
    const apiKey = this.key ?? env.get('ELEVENLABS_API_KEY')?.release()
    if (!apiKey) {
      this.logger.error('Sem chave: preencha ELEVENLABS_API_KEY no apps/api/.env ou passe --key.')
      this.exitCode = 1
      return
    }

    const accents = ACCENTS[this.language]
    if (!accents) {
      this.logger.error(`Idioma desconhecido: ${this.language}. Use en ou zh.`)
      this.exitCode = 1
      return
    }

    for (const gender of ['female', 'male']) {
      const library = await this.fetchVoices(apiKey, gender)
      const voices = library
        .filter((voice) => accents.includes((voice.accent ?? '').toLowerCase()))
        .sort((a, b) => (b.usage_character_count_1y ?? 0) - (a.usage_character_count_1y ?? 0))
        .slice(0, this.limit)

      this.logger.info(`${this.language} · ${gender === 'female' ? 'feminina' : 'masculina'}`)
      if (voices.length === 0) this.logger.warning('nenhuma voz encontrada')

      for (const voice of voices) {
        console.log(
          [
            `  ${voice.name}  [${voice.voice_id}]`,
            `    sotaque: ${voice.accent ?? '?'} · idade: ${voice.age ?? '?'} · uso: ${voice.use_case ?? '?'}` +
              ` · ${voice.descriptive ?? ''}`,
            `    uso no último ano: ${(voice.usage_character_count_1y ?? 0).toLocaleString('pt-BR')} caracteres` +
              (voice.free_users_allowed === false ? ' · só planos pagos' : ''),
            `    ouvir: ${voice.preview_url ?? '-'}`,
            `    dono: ${voice.public_owner_id}`,
          ].join('\n')
        )
      }
    }
  }

  private async fetchVoices(apiKey: string, gender: string): Promise<SharedVoice[]> {
    const query = new URLSearchParams({
      language: this.language,
      gender,
      page_size: '100',
    })
    const response = await fetch(`https://api.elevenlabs.io/v1/shared-voices?${query}`, {
      headers: { 'xi-api-key': apiKey },
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) {
      throw new Error(`ElevenLabs respondeu ${response.status}: ${await response.text()}`)
    }
    const body = (await response.json()) as { voices?: SharedVoice[] }
    return body.voices ?? []
  }
}
