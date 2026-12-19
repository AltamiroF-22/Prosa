/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import {
  throttleAudio,
  throttleCorrections,
  throttleTextWriting,
  throttleLogin,
  throttleSignup,
  throttlePronunciations,
  throttleTranscriptions,
  throttleTranslations,
} from '#start/limiter'
import router from '@adonisjs/core/services/router'
import { controllers } from '#generated/controllers'

router.get('health', [controllers.Health, 'show']).as('health')

router
  .group(() => {
    router.post('signup', [controllers.NewAccount, 'store']).as('signup').use(throttleSignup)
    router.post('login', [controllers.AccessTokens, 'store']).as('login').use(throttleLogin)

    router
      .group(() => {
        router.get('me', [controllers.Profile, 'show']).as('me')
        router.post('logout', [controllers.AccessTokens, 'destroy']).as('logout')
      })
      .use(middleware.auth())
  })
  .prefix('auth')
  .as('auth')

/**
 * Estudo: tudo exige login, e cada serviço filtra pelo usuário logado.
 */
router
  .group(() => {
    // Revisão: a fila do dia, com os cards das frases, e a resposta a cada um
    router.get('review', [controllers.Review, 'show']).as('review.show')
    router
      .post('review/cards/:id/answer', [controllers.Review, 'answer'])
      .where('id', router.matchers.number())
      .as('review.answer')
    // o primeiro contato com a frase nova (VUL-52): copiar ou repetir, sem IA nem FSRS
    router
      .post('review/cards/:id/copy', [controllers.Review, 'copy'])
      .where('id', router.matchers.number())
      .as('review.copy')
    // a correção do que se escreveu (IA, só quando não é igual à referência)
    router
      .post('review/cards/:id/correction', [controllers.Review, 'correct'])
      .where('id', router.matchers.number())
      .use(throttleCorrections)
      .as('review.correction')
    // o "Pedir tradução" do card: a palavra na frase e a frase (conta como ajuda)
    router
      .post('review/cards/:id/translation', [controllers.Review, 'translate'])
      .where('id', router.matchers.number())
      .use(throttleTranslations)
      .as('review.translation')
    router.post('cards', [controllers.Cards, 'store']).as('cards.store')
    router
      .post('cards/:id/reveal', [controllers.Texts, 'reveal'])
      .where('id', router.matchers.number())
      .as('cards.reveal')

    // Fontes e leitor
    router.get('sources', [controllers.Sources, 'index']).as('sources.index')
    router.post('sources', [controllers.Sources, 'store']).as('sources.store')
    router.post('sources/difficulty', [controllers.Sources, 'difficulty']).as('sources.difficulty')
    router
      .post('sources/write', [controllers.Sources, 'write'])
      .as('sources.write')
      .use(throttleTextWriting)
    router
      .get('texts/:id', [controllers.Texts, 'show'])
      .where('id', router.matchers.number())
      .as('texts.show')
    router
      .post('texts/:id/marks', [controllers.Texts, 'mark'])
      .where('id', router.matchers.number())
      .as('texts.mark')
    router
      .patch('texts/:id/progress', [controllers.Texts, 'progress'])
      .where('id', router.matchers.number())
      .as('texts.progress')
    // Menu do leitor: ver a definição (só lê: nada é gravado, sem IA)
    router
      .get('texts/:id/definition', [controllers.Texts, 'definition'])
      .where('id', router.matchers.number())
      .as('texts.definition')
    // Menu do leitor: traduzir a palavra e a frase (IA, só sob pedido)
    router
      .post('texts/:id/word-translation', [controllers.Texts, 'translateWord'])
      .where('id', router.matchers.number())
      .use(throttleTranslations)
      .as('texts.word_translation')
    router
      .post('texts/:id/translation', [controllers.Texts, 'translate'])
      .where('id', router.matchers.number())
      .use(throttleTranslations)
      .as('texts.translation')
    // Modo "com apoio" (VUL-48): a tradução embaixo de cada frase, da página aberta e da seguinte
    router
      .get('texts/:id/sentence-translations', [controllers.Texts, 'sentences'])
      .where('id', router.matchers.number())
      .as('texts.sentence_translations')
    router
      .post('texts/:id/sentence-translations', [controllers.Texts, 'translateSentences'])
      .where('id', router.matchers.number())
      .use(throttleTranslations)
      .as('texts.translate_sentences')
    // Pinyin sobre o texto: pedir a leitura de um caractere sabido (o sinal de dúvida)
    router.post('reading-doubts', [controllers.Texts, 'doubt']).as('reading_doubts.store')

    // Marcas: o painel, desmarcar, o sentido e a sugestão da IA
    router
      .get('occurrences/:id', [controllers.Occurrences, 'show'])
      .where('id', router.matchers.number())
      .as('occurrences.show')
    router
      .delete('occurrences/:id', [controllers.Occurrences, 'destroy'])
      .where('id', router.matchers.number())
      .as('occurrences.destroy')
    router
      .get('occurrences/:id/senses', [controllers.Occurrences, 'senses'])
      .where('id', router.matchers.number())
      .as('occurrences.senses')
    router
      .put('occurrences/:id/sense', [controllers.Occurrences, 'chooseSense'])
      .where('id', router.matchers.number())
      .as('occurrences.sense')
    router
      .post('occurrences/:id/suggestion', [controllers.Occurrences, 'acceptSuggestion'])
      .where('id', router.matchers.number())
      .as('occurrences.suggestion')
    // "Já sei (neste sentido)" e "voltar a estudar" (VUL-14)
    router
      .put('occurrences/:id/known', [controllers.Occurrences, 'known'])
      .where('id', router.matchers.number())
      .as('occurrences.known')

    // Baralhos
    router.get('decks', [controllers.Decks, 'index']).as('decks.index')
    router
      .post('cards/:id/archive', [controllers.Cards, 'archive'])
      .where('id', router.matchers.number())
      .as('cards.archive')
    router
      .delete('cards/:id/known', [controllers.Cards, 'forget'])
      .where('id', router.matchers.number())
      .as('cards.forget')
  })
  .use(middleware.auth())

/**
 * Áudio gerado no servidor (fora do core), a chave de voz do usuário e a voz
 * que ele escolhe por idioma.
 */
router
  .group(() => {
    router.get('audio', [controllers.Audio, 'show']).as('audio.show').use(throttleAudio)
    router.get('audio/timed', [controllers.Audio, 'timed']).as('audio.timed').use(throttleAudio)
    router.get('audio/settings', [controllers.Audio, 'settings']).as('audio.settings')
    router
      .put('audio/keys/:provider', [controllers.Audio, 'saveKey'])
      .as('audio.keys.save')
      .use(throttleAudio)
    router.delete('audio/keys/:provider', [controllers.Audio, 'deleteKey']).as('audio.keys.delete')
    router.get('audio/voices', [controllers.Audio, 'voices']).as('audio.voices')
    router
      .put('audio/voices/:language', [controllers.Audio, 'saveVoice'])
      .as('audio.voices.save')
      .use(throttleAudio)
    router
      .delete('audio/voices/:language', [controllers.Audio, 'deleteVoice'])
      .as('audio.voices.delete')

    // O "Ouvir tudo" do leitor: um pedaço (parágrafo) por vez, com o tempo de cada palavra
    router
      .get('texts/:id/audio/pieces', [controllers.Audio, 'textPieces'])
      .where('id', router.matchers.number())
      .as('texts.audio.pieces')
    router
      .get('texts/:id/audio/pieces/:n', [controllers.Audio, 'textPiece'])
      .where('id', router.matchers.number())
      .where('n', router.matchers.number())
      .as('texts.audio.piece')
      .use(throttleAudio)

    // O shadowing do leitor: uma frase inteira por vez, com o tempo de cada palavra
    router
      .get('texts/:id/audio/sentences', [controllers.Audio, 'textSentences'])
      .where('id', router.matchers.number())
      .as('texts.audio.sentences')
    router
      .get('texts/:id/audio/sentences/:n', [controllers.Audio, 'textSentence'])
      .where('id', router.matchers.number())
      .where('n', router.matchers.number())
      .as('texts.audio.sentence')
      .use(throttleAudio)
  })
  .use(middleware.auth())

/**
 * Responder falando (fora do core): a gravação vira texto e é descartada.
 * Usa a mesma chave da voz (ElevenLabs). A nota de pronúncia (VUL-40) vai
 * ao Azure, e a gravação também é descartada.
 */
router
  .group(() => {
    router.get('speech/settings', [controllers.Speech, 'settings']).as('speech.settings')
    router
      .post('speech/transcriptions', [controllers.Speech, 'transcribe'])
      .as('speech.transcriptions')
      .use(throttleTranscriptions)
    router
      .post('speech/pronunciations', [controllers.Speech, 'pronounce'])
      .as('speech.pronunciations')
      .use(throttlePronunciations)
  })
  .use(middleware.auth())

/**
 * A IA do usuário (fora do core): qual ele usa (Claude ou ChatGPT) e as
 * chaves dele.
 */
router
  .group(() => {
    router.get('ai/settings', [controllers.Ai, 'settings']).as('ai.settings')
    router.put('ai/provider', [controllers.Ai, 'choose']).as('ai.provider')
    router
      .put('ai/keys/:provider', [controllers.Ai, 'saveKey'])
      .as('ai.keys.save')
      .use(throttleAudio)
    router.delete('ai/keys/:provider', [controllers.Ai, 'deleteKey']).as('ai.keys.delete')
  })
  .use(middleware.auth())

/**
 * O nível de cada idioma do usuário e os andaimes do modo iniciante (VUL-44).
 */
router
  .group(() => {
    router
      .get('language-settings', [controllers.LanguageSettings, 'show'])
      .as('languageSettings.show')
    router
      .patch('language-settings/:language', [controllers.LanguageSettings, 'update'])
      .as('languageSettings.update')

    // os primeiros passos (VUL-51)
    router.get('tips', [controllers.Tips, 'show']).as('tips.show')
    router.post('tips/seen', [controllers.Tips, 'dismiss']).as('tips.dismiss')
  })
  .use(middleware.auth())
