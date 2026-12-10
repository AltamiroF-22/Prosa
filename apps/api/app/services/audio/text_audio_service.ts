import { inject } from '@adonisjs/core'
import { Exception } from '@adonisjs/core/exceptions'
import {
  getLanguageAdapter,
  speechPieces,
  speechSentences,
  type LanguageAdapter,
  type LanguageCode,
  type SpeechPiece,
  type SpokenWord,
  type TextAudioPiecesView,
  type TextAudioPieceView,
  type TimedAudioView,
} from '@prosa/shared'
import audioConfig from '#config/audio'
import Text from '#models/text'
import type { Owner } from '#models/mixins/owned_by_user'
import AudioService, { normalizeSpeechText } from '#services/audio/audio_service'
import type { CharAlignment } from '#services/audio/tts_provider'

/** Como o texto é cortado: em parágrafos (o "Ouvir tudo") ou em frases (o shadowing). */
export type SpeechCut = 'pieces' | 'sentences'

/**
 * O texto do leitor falado um pedaço por vez, cada um com o tempo de cada
 * palavra:
 * - `pieces`: um por parágrafo (o "Ouvir tudo"; ver `speechPieces`);
 * - `sentences`: uma frase inteira por vez, gerada sozinha e nunca
 *   recortada do áudio do parágrafo (o shadowing; ver `speechSentences`).
 *
 * O corte fica aqui, no servidor, e o áudio sai do AudioService (cache,
 * chaves e limites de sempre). Texto de outro usuário não é achado (404).
 */
@inject()
export default class TextAudioService {
  constructor(private audio: AudioService) {}

  /** Os pedaços do texto, sem gerar nada. */
  async pieces(
    user: Owner,
    textId: number,
    by: SpeechCut = 'pieces'
  ): Promise<TextAudioPiecesView> {
    const text = await this.findText(user, textId)
    return { textId: text.id, pieces: cut(text, by) }
  }

  /** O áudio de um pedaço (do cache ou gerado agora) e o tempo de cada palavra. */
  async piece(
    user: Owner,
    textId: number,
    index: number,
    by: SpeechCut = 'pieces'
  ): Promise<TextAudioPieceView> {
    const text = await this.findText(user, textId)
    const pieces = cut(text, by)
    const piece = pieces[index]
    if (!piece) {
      throw new Exception('Este texto não tem esse pedaço.', { status: 404, code: 'E_NOT_FOUND' })
    }

    const body = (item: SpeechPiece) => text.body.slice(item.start, item.end)
    // o texto vizinho só vale dentro do mesmo parágrafo: entre parágrafos a pausa é natural
    const neighbor = (item: SpeechPiece | undefined) =>
      item && item.paragraph === piece.paragraph ? body(item) : undefined

    const { view, alignment } = await this.audio.timedClip(user, {
      text: body(piece),
      language: text.language,
      context: { previous: neighbor(pieces[index - 1]), next: neighbor(pieces[index + 1]) },
    })

    return {
      ...view,
      ...piece,
      index,
      words: spokenWords(getLanguageAdapter(text.language), body(piece), piece.start, alignment),
    }
  }

  /**
   * Uma frase solta, fora de um texto do leitor (a revisão): o áudio e o
   * tempo de cada palavra, com a posição no texto como foi pedido sem os
   * espaços das pontas.
   */
  async timed(user: Owner, text: string, language: LanguageCode): Promise<TimedAudioView> {
    const spoken = normalizeSpeechText(text)
    const { view, alignment } = await this.audio.timedClip(user, { text: spoken, language })
    return { ...view, words: spokenWords(getLanguageAdapter(language), spoken, 0, alignment) }
  }

  private findText(user: Owner, textId: number) {
    return Text.ownedBy(user).where('texts.id', textId).firstOrFail()
  }
}

function cut(text: Text, by: SpeechCut) {
  const split = by === 'sentences' ? speechSentences : speechPieces
  return split(getLanguageAdapter(text.language), text.body, audioConfig.maxTextChars)
}

/**
 * As palavras do pedaço com o tempo de cada uma: do primeiro caractere ao
 * último dela. `offset` leva a posição para o texto inteiro. Sem tempo,
 * ou com um tempo que não corresponde ao texto (outra forma Unicode),
 * nenhuma palavra: melhor sem destaque que com o destaque errado.
 */
export function spokenWords(
  adapter: Pick<LanguageAdapter, 'tokenize'>,
  text: string,
  offset: number,
  alignment: CharAlignment | null
): SpokenWord[] {
  if (
    !alignment ||
    alignment.start.length !== text.length ||
    alignment.end.length !== text.length
  ) {
    return []
  }
  return adapter
    .tokenize(text)
    .filter((token) => token.isWord)
    .map((token) => ({
      start: token.start + offset,
      end: token.end + offset,
      t0: alignment.start[token.start] / 1000,
      t1: alignment.end[token.end - 1] / 1000,
    }))
}
