import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { PronunciationView, ReviewCorrectionView, ReviewItem } from '@prosa/shared'
import RevisaoPage from '~/pages/revisao.vue'
import { shortInterval, waitMessage } from '~/utils/review'

/**
 * Tela Revisão: a fila do dia com os cards das frases (traduzir, mudança,
 * criar), cada um com o enunciado pronto; conferir, virar e responder
 * (também pelas teclas). A API e o áudio são falsos.
 */
const fake = vi.hoisted(() => {
  const state = {
    answers: [] as { cardId: number; body: Record<string, unknown> }[],
    reveals: [] as { cardId: number; what: string }[],
    translations: [] as number[],
    played: [] as string[],
    /** Os que tocaram devagar (a 0,75). */
    slow: [] as string[],
    corrections: [] as { cardId: number; typed: string }[],
    /** A resposta falada: se há transcrição, o que o app "entende" e o que foi mandado. */
    speech: {
      available: false,
      heard: '',
      fail: null as null | { status: number; code: string; message: string },
      sent: [] as { language: string; durationMs: number }[],
      /** Solta a gravação em andamento (o "Parar" do microfone falso). */
      endTake: null as null | (() => void),
      local: [] as string[],
      /** Os trechos da gravação tocados (a palavra da pessoa). */
      segments: [] as { src: string; fromMs?: number; toMs?: number }[],
      /** Há nota de pronúncia, o que ela recebeu e o que ela dá. */
      pronunciation: false,
      graded: [] as { text: string; durationMs: number; type: string }[],
      grade: (text: string): PronunciationView => ({ text, score: 95, words: [], provider: 'azure' }),
    },
    /** O que a IA (falsa) responde à correção. */
    correction: (typed: string): ReviewCorrectionView => ({
      exact: false,
      correct: true,
      corrected: typed,
      mistakes: [],
      tip: '',
      suggested: 'limpo',
    }),
  }
  return { state }
})

function item(
  id: number,
  card: Pick<ReviewItem['card'], 'kind' | 'change'>,
  term: string,
  sentence: string,
  exercise: ReviewItem['exercise']
): ReviewItem {
  const start = sentence.indexOf(term)
  return {
    reason: 'due',
    card: { id, ...card, state: 2, reps: 3, lapses: 2, helpReveals: 1 },
    senseCardId: id * 1000,
    exercise,
    lexeme: { id: id * 10, term, kind: 'word' },
    sense: { id: id * 100, partOfSpeech: 'adj', gloss: 'unwilling', isOwn: false },
    reading: '/rɪˈlʌktənt/',
    sentence: { text: sentence, start, end: start + term.length },
    deck: 'Notas da semana',
    intervals: { limpo: 11 * 24 * 60, travei: 4 * 24 * 60, nao_lembrei: 10 },
  }
}

/** A fila vazia (VUL-51): a Revisão explica de onde vêm os exercícios. */
const emptyQueue = vi.hoisted(() => ({ on: false }))

mockNuxtImport('useReadingApi', () => () => ({
  async review() {
    if (emptyQueue.on) return { language: 'en', newPerDay: 20, newRemaining: 20, items: [] }
    return {
      language: 'en',
      newPerDay: 20,
      newRemaining: 20,
      items: [
        item(1, { kind: 'traduzir', change: null }, 'thorough', 'She gave a thorough answer.', {
          instruction: 'Traduza para o inglês',
          prompt: 'Ela deu uma resposta minuciosa.',
          reference: 'She gave a thorough answer.',
          hints: [
            { kind: 'gramatica', text: 'o adjetivo vem antes do substantivo' },
            { kind: 'comeco', text: 'She g…' },
            { kind: 'palavra', text: 'thorough' },
          ],
        }),
        item(
          2,
          { kind: 'mudanca', change: 'negativa' },
          'reluctant',
          'The team was reluctant to change.',
          {
            instruction: 'Passe para a negativa',
            prompt: 'The team was reluctant to change.',
            reference: 'The team was not reluctant to change.',
            hints: [],
          }
        ),
      ],
    }
  },
  async answer(cardId: number, body: Record<string, unknown>) {
    fake.state.answers.push({ cardId, body })
  },
  async correct(cardId: number, typed: string) {
    fake.state.corrections.push({ cardId, typed })
    return fake.state.correction(typed)
  },
  async reviewTranslation(cardId: number) {
    fake.state.translations.push(cardId)
    return {
      term: { text: 'reluctant', translation: 'relutante' },
      sentence: 'A equipe relutava em mudar.',
      helpReveals: 2,
    }
  },
  async reveal(cardId: number, what: string) {
    fake.state.reveals.push({ cardId, what })
    return {
      cardId,
      helpReveals: 2,
      what,
      readings: [],
      translations: [{ lang: 'pt', definition: 'relutante' }],
      explanations: [],
    }
  },
}))

mockNuxtImport('useAudio', () => () => ({
  async play(text: string, _adapter: unknown, options: { slow?: boolean } = {}) {
    fake.state.played.push(text)
    if (options.slow) fake.state.slow.push(text)
    return { via: 'generated', reason: null, browser: null }
  },
  async playWord(text: string, _adapter: unknown, options: { slow?: boolean; onEnd?: () => void } = {}) {
    fake.state.played.push(text)
    if (options.slow) fake.state.slow.push(text)
    options.onEnd?.()
    return { via: 'generated', reason: null, browser: null }
  },
  /**
   * A frase solta com o tempo de cada palavra: as duas primeiras palavras,
   * e o áudio parado em 0,3 s (na segunda).
   */
  async playTimed(
    text: string,
    _adapter: unknown,
    options: { slow?: boolean; onTimed?: (clip: unknown, audio: unknown) => void } = {}
  ) {
    fake.state.played.push(text)
    if (options.slow) fake.state.slow.push(text)
    const [first, second] = [...text.matchAll(/\S+/g)]
    const words = [first, second]
      .filter((match) => match !== undefined)
      .map((match, at) => ({
        start: match.index,
        end: match.index + match[0].length,
        t0: at * 0.25,
        t1: at * 0.25 + 0.2,
      }))
    options.onTimed?.({ url: 'blob:fala', cached: true, provider: 'a', words }, { currentTime: 0.3, ended: false })
    return { via: 'generated', reason: null, browser: null }
  },
  /** A gravação da pessoa: acaba na hora (o onEnd emenda a versão certa). */
  async playLocal(src: string, options: { onEnd?: () => void; fromMs?: number; toMs?: number } = {}) {
    if (options.fromMs !== undefined) fake.state.speech.segments.push({ src, fromMs: options.fromMs, toMs: options.toMs })
    else fake.state.speech.local.push(src)
    options.onEnd?.()
    return { via: 'recording', reason: null, browser: null }
  },
  stop() {},
  notice: () => null,
}))

mockNuxtImport('useSpeechApi', () => () => ({
  async settings() {
    return {
      available: fake.state.speech.available,
      appSecondsToday: 0,
      appDailySeconds: 900,
      maxMs: 30_000,
      pronunciation: fake.state.speech.pronunciation,
    }
  },
  async pronounce(wav: Blob, _language: string, durationMs: number, text: string) {
    fake.state.speech.graded.push({ text, durationMs, type: wav.type })
    return fake.state.speech.grade(text)
  },
  async transcribe(_audio: Blob, language: string, durationMs: number) {
    fake.state.speech.sent.push({ language, durationMs })
    const fail = fake.state.speech.fail
    if (fail) {
      const { FetchError } = await import('ofetch')
      throw Object.assign(new FetchError(fail.message), {
        status: fail.status,
        data: { code: fail.code, message: fail.message, attempts: [] },
      })
    }
    return { text: fake.state.speech.heard, provider: 'elevenlabs' }
  },
}))

/** A conversão para WAV (Web Audio, que o teste não tem). */
vi.mock('~/utils/wav', () => ({
  PRONUNCIATION_SAMPLE_RATE: 16_000,
  toWav16k: async () => new Blob(['wav'], { type: 'audio/wav' }),
  encodeWav: () => new Blob(),
}))

/** O microfone falso: grava até o stop() e dá uma gravação de 2,5 s. */
mockNuxtImport('useRecorder', () => () => {
  const url = ref<string | null>(null)
  const blob = shallowRef<Blob | null>(null)
  const durationMs = ref(0)
  return {
    url,
    blob,
    durationMs,
    recording: ref(false),
    async start() {
      let resolve!: (value: string | null) => void
      const done = new Promise<string | null>((r) => (resolve = r))
      fake.state.speech.endTake = () => {
        fake.state.speech.endTake = null
        blob.value = new Blob(['fala'], { type: 'audio/webm' })
        durationMs.value = 2500
        url.value = 'blob:minha-fala'
        resolve(url.value)
      }
      return { done }
    },
    stop: () => fake.state.speech.endTake?.(),
    cancel() {
      fake.state.speech.endTake = null
    },
    clear() {
      url.value = null
      blob.value = null
    },
  }
})

/** Espera um quadro (a palavra falada é lida a cada quadro) e o Vue redesenhar. */
async function nextFrame() {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  await flushPromises()
}

const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }))

describe('Revisão', () => {
  beforeEach(() => {
    Object.assign(fake.state, {
      answers: [],
      reveals: [],
      translations: [],
      played: [],
      slow: [],
      corrections: [],
      speech: {
        available: false,
        heard: '',
        fail: null,
        sent: [],
        endTake: null,
        local: [],
        segments: [],
        pronunciation: false,
        graded: [],
        grade: (text: string): PronunciationView => ({ text, score: 95, words: [], provider: 'azure' }),
      },
      correction: (typed: string): ReviewCorrectionView => ({
        exact: false,
        correct: true,
        corrected: typed,
        mistakes: [],
        tip: '',
        suggested: 'limpo',
      }),
    })
    // o Blob do ambiente de teste não é o do Node: o link do WAV é falso
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fala-wav')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    // um navegador com microfone (a gravação mesmo é o useRecorder falso)
    vi.stubGlobal('MediaRecorder', function MediaRecorder() {})
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => ({}) },
      configurable: true,
    })
    const session = useSessionStore()
    session.user = { id: 1, fullName: 'Ana', email: 'ana@prosa.test', role: 'member' }
    session.ready = true
    usePreferencesStore().setLanguage('en')
    emptyQueue.on = false
  })

  it('vazia: explica de onde vêm os exercícios e leva ao leitor (VUL-51)', async () => {
    emptyQueue.on = true
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()

    expect(page.find('.empty').text()).toContain('Os exercícios nascem do que você marca no leitor')
    expect(page.find('.empty a').attributes('href')).toBe('/leitor')
    page.unmount()
  })

  it('traduz, confere a negativa, responde pelas teclas e encerra a fila', async () => {
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()

    // card de traduzir: a frase de origem em português, para escrever em inglês
    expect(page.find('[data-testid="rev-pos"]').text()).toBe('1 / 2')
    expect(page.find('[data-testid="rev-kind"]').text()).toBe('Traduza')
    expect(page.text()).toContain('Traduza para o inglês')
    // o "?" só existe nas mudanças
    expect(page.find('[data-testid="rev-change-help"]').exists()).toBe(false)
    expect(page.text()).toContain('Ela deu uma resposta minuciosa.')
    expect(page.text()).toContain('Notas da semana · travou 2× · pediu ajuda 1×')
    expect(page.text()).not.toContain('/rɪˈlʌktənt/')
    // a palavra é parte da resposta: escondida (e sem ouvir) até conferir
    expect(page.find('[data-testid="rev-term"]').text()).toBe('？')
    expect(page.text()).not.toContain('Ouvir a palavra')
    // o enunciado é em português: nada para ouvir antes de conferir
    expect(page.findAll('button').some((button) => button.text() === 'Ouvir a frase')).toBe(false)

    await page.find('#rev-in').setValue('She gave a thorough answer')
    press('Enter')
    await flushPromises()
    // sem o ponto final não é igual à referência: a IA corrige (e aceita)
    expect(fake.state.corrections).toEqual([{ cardId: 1, typed: 'She gave a thorough answer' }])
    expect(page.find('[data-testid="rev-typed"]').classes()).toContain('right')
    expect(page.find('[data-testid="rev-correction"]').text()).toContain('Está certo')
    expect(page.find('[data-testid="rev-term"]').text()).toBe('thorough')
    expect(page.text()).toContain('/rɪˈlʌktənt/')
    // a referência é a própria frase de origem: ela não aparece duas vezes
    expect(page.find('.origin').exists()).toBe(false)
    expect(page.find('a[href^="https://youglish.com/pronounce/thorough"]').exists()).toBe(true)
    // a correção sugere a resposta: o botão fica em destaque, e quem escolhe é a pessoa
    expect(page.find('[data-testid="rev-suggested"]').text()).toContain('A correção sugere Saiu limpo')
    expect(page.find('[data-suggested]').text()).toContain('Saiu limpo')
    // cada botão diz em quanto tempo o card volta com aquela resposta
    expect(page.findAll('[data-testid="rev-when"]').map((when) => when.text())).toEqual([
      `volta em ${shortInterval(11 * 24 * 60)}`,
      `volta em ${shortInterval(4 * 24 * 60)}`,
      'volta em 10 min',
    ])

    press('1')
    await flushPromises()
    expect(fake.state.answers[0]).toMatchObject({
      cardId: 1,
      body: {
        answer: 'limpo',
        typed: 'She gave a thorough answer',
        helpUsed: false,
        hintsUsed: 0,
        suggestedAnswer: 'limpo',
      },
    })

    // card da negativa: escreve, pede ajuda (conta no card do sentido) e confere com a referência
    expect(page.find('[data-testid="rev-pos"]').text()).toBe('2 / 2')
    expect(page.find('[data-testid="rev-kind"]').text()).toBe('negativa')
    expect(page.text()).toContain('Passe para a negativa')
    // o "?" explica a mudança: o que é, como se faz e um exemplo
    await page.find('[data-testid="rev-change-help"]').trigger('click')
    await flushPromises()
    const guide = document.querySelector('[data-testid="rev-change-guide"]')
    expect(guide?.textContent).toContain('Dizer que algo NÃO acontece.')
    expect(guide?.textContent).toContain('She doesn’t like tea.')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    // na mudança a palavra já está no enunciado: fica à vista
    expect(page.find('[data-testid="rev-term"]').text()).toBe('reluctant')
    // a frase a mudar se ouve antes de conferir, normal e devagar
    await page.findAll('button').find((button) => button.text() === 'Ouvir a frase')!.trigger('click')
    // a palavra falada fica em roxo na frase, como no leitor
    await nextFrame()
    expect(page.find('[data-testid="rev-prompt"] [data-testid="spoken-word"]').text()).toBe('team')
    await page.find('button[aria-label="Ouvir a frase devagar"]').trigger('click')
    expect(fake.state.played).toEqual(['The team was reluctant to change.', 'The team was reluctant to change.'])
    expect(fake.state.slow).toEqual(['The team was reluctant to change.'])
    fake.state.played = []
    await page.find('#rev-in').setValue('  the team was NOT reluctant to change. ')

    const helpButton = page.findAll('button').find((button) => button.text() === 'Pedir tradução')!
    await helpButton.trigger('click')
    await flushPromises()
    // a tradução é a da palavra na frase e a da frase, pedida pelo card da frase
    expect(fake.state.translations).toEqual([2])
    expect(fake.state.reveals).toEqual([])
    const translated = page.find('[data-testid="rev-translation"]').text()
    expect(translated).toContain('reluctant → relutante')
    expect(translated).toContain('A equipe relutava em mudar.')

    const check = page.findAll('button').find((button) => button.text().startsWith('Conferir'))!
    await check.trigger('click')
    await flushPromises()
    // igual à referência (só espaços e maiúsculas mudam): a IA não entra
    expect(fake.state.corrections).toHaveLength(1)
    expect(page.find('[data-testid="rev-typed"]').classes()).toContain('right')
    expect(page.find('[data-testid="rev-correction"]').text()).toBe('✓ Igual à referência.')
    // a referência diria o mesmo que a resposta: não se repete
    expect(page.find('[data-testid="rev-reference"]').exists()).toBe(false)

    // ouvir a referência sai pelo useAudio (áudio gerado no servidor)
    const listen = page.findAll('button').find((button) => button.text() === 'Ouvir a referência')!
    await listen.trigger('click')
    expect(fake.state.played).toEqual(['The team was not reluctant to change.'])

    // igual à referência sugere "saiu limpo", mas com ajuda ele vale "travei": é o sugerido
    expect(page.find('[data-testid="rev-suggested"]').text()).toContain('A correção sugere Travei')
    expect(page.find('[data-suggested]').text()).toContain('Travei')
    // Enter confirma a sugestão
    press('Enter')
    await flushPromises()
    expect(fake.state.answers[1]).toMatchObject({
      cardId: 2,
      body: {
        answer: 'travei',
        typed: 'the team was NOT reluctant to change.',
        helpUsed: true,
        suggestedAnswer: 'limpo',
      },
    })

    expect(page.text()).toContain('Fila encerrada')
    expect(page.text()).toContain('2 de 2')
    expect(page.text()).toContain('1 saiu limpa. As outras voltam antes.')
  })

  it('a resposta errada volta corrigida, com a explicação', async () => {
    fake.state.correction = () => ({
      exact: false,
      correct: false,
      corrected: 'She gave a thorough answer.',
      mistakes: [
        { wrong: '', right: 'a', why: 'faltou o artigo antes de “thorough answer”' },
        { wrong: 'answer', right: 'answer.', why: 'falta o ponto final' },
      ],
      tip: '',
      suggested: 'nao_lembrei',
    })
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()

    await page.find('#rev-in').setValue('She gave thorough answer')
    press('Enter')
    await flushPromises()

    // errou: borda vermelha; a correção marca o que entrou; cada erro numa linha
    const typedBox = page.find('[data-testid="rev-typed"]')
    expect(typedBox.classes()).toContain('wrong')
    expect(typedBox.text()).toBe('She gave thorough answer')
    const corrected = page.find('[data-testid="rev-corrected"]')
    expect(corrected.text()).toBe('She gave a thorough answer.')
    expect(corrected.findAll('mark.good').map((mark) => mark.text())).toEqual(['a', '.'])
    const mistakes = page.findAll('[data-testid="rev-mistakes"] li')
    expect(mistakes).toHaveLength(2)
    expect(mistakes[0]!.text()).toContain('faltou')
    expect(mistakes[0]!.find('mark.good').text()).toBe('a')
    expect(mistakes[1]!.find('s.bad').text()).toBe('answer')
    expect(mistakes[1]!.text()).toContain('falta o ponto final')
    // errou: a correção sugere "não lembrei"
    expect(page.find('[data-testid="rev-suggested"]').text()).toContain('A correção sugere Não lembrei')
    // com a correção na tela, a referência não se repete
    expect(page.find('[data-testid="rev-reference"]').exists()).toBe(false)
    // a correção se ouve, normal e devagar
    await page.findAll('button').find((button) => button.text() === 'Ouvir a correção')!.trigger('click')
    await page.find('button[aria-label="Ouvir a correção devagar"]').trigger('click')
    expect(fake.state.played).toEqual(['She gave a thorough answer.', 'She gave a thorough answer.'])
    expect(fake.state.slow).toEqual(['She gave a thorough answer.'])
    // a palavra falada fica em roxo na correção, sem tirar o verde do que ela pôs
    await nextFrame()
    const correctedNow = page.find('[data-testid="rev-corrected"]')
    expect(correctedNow.find('[data-testid="spoken-word"]').text()).toBe('gave')
    expect(correctedNow.text()).toBe('She gave a thorough answer.')
    expect(correctedNow.findAll('mark.good').map((mark) => mark.text())).toEqual(['a', '.'])
    page.unmount()
  })

  it('travou: pede dica até três vezes, e a próxima ajuda é a resposta inteira', async () => {
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()
    const hintButton = () => page.find('[data-testid="rev-hint"]')
    const shown = () => page.findAll('[data-testid="rev-hints"] .tip').map((li) => li.findAll('span').map((span) => span.text()).join(': '))

    expect(hintButton().text()).toContain('Pedir dica 1 de 3')
    expect(page.find('[data-testid="rev-hints"]').exists()).toBe(false)

    await hintButton().trigger('click')
    expect(shown()).toEqual(['pista: o adjetivo vem antes do substantivo'])
    expect(hintButton().text()).toContain('Pedir dica 2 de 3')
    // o card mostra quantas a pessoa pediu
    expect(page.find('[data-testid="rev-hints-used"]').text()).toBe('· 1 de 3 dicas agora')

    await hintButton().trigger('click')
    await hintButton().trigger('click')
    expect(shown()).toEqual([
      'pista: o adjetivo vem antes do substantivo',
      'começo: She g…',
      'a palavra: thorough',
    ])
    expect(page.find('[data-testid="rev-hints-used"]').text()).toBe('· 3 de 3 dicas agora')
    // pedir dica não vai à API
    expect(fake.state.translations).toEqual([])
    expect(fake.state.reveals).toEqual([])

    // depois da última dica, a resposta inteira: é o mesmo que conferir
    expect(hintButton().text()).toContain('Ver a resposta')
    await page.find('#rev-in').setValue('She gave a thorough answer.')
    await hintButton().trigger('click')
    await flushPromises()
    expect(page.find('[data-testid="rev-correction"]').text()).toBe('✓ Igual à referência.')
    // com dica, "saiu limpo" fica bloqueado; "travei" é o sugerido
    expect(page.find('[data-suggested]').text()).toContain('Travei')
    expect(page.find('[data-blocked]').text()).toContain('Saiu limpo')
    // o botão bloqueado diz por quê, no lugar do tempo
    expect(page.find('[data-blocked] [data-testid="rev-when"]').text()).toBe('não vale com ajuda')
    expect(page.find('[data-testid="rev-suggested"]').text()).toContain('Com ajuda, “saiu limpo” não vale.')
    press('1')
    await flushPromises()
    expect(fake.state.answers).toEqual([])

    press('Enter')
    await flushPromises()
    expect(fake.state.answers[0]).toMatchObject({
      cardId: 1,
      body: { answer: 'travei', helpUsed: true, hintsUsed: 3, suggestedAnswer: 'limpo' },
    })
    // o card seguinte começa sem dica (e esse não tem nenhuma)
    expect(page.find('[data-testid="rev-hints-used"]').exists()).toBe(false)
    expect(hintButton().exists()).toBe(false)
    page.unmount()
  })

  it('nada digitado: só "não lembrei" vale', async () => {
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()

    press('Enter')
    await flushPromises()
    // nada para corrigir: a IA não entra
    expect(fake.state.corrections).toEqual([])
    expect(page.find('[data-testid="rev-suggested"]').text()).toContain('Nada digitado: fica como Não lembrei')
    expect(page.find('[data-suggested]').text()).toContain('Não lembrei')
    expect(page.findAll('[data-blocked]').map((button) => button.text())).toEqual([
      expect.stringContaining('Saiu limpo'),
      expect.stringContaining('Travei'),
    ])
    // as teclas dos bloqueados não respondem
    press('1')
    press('2')
    await flushPromises()
    expect(fake.state.answers).toEqual([])

    press('Enter')
    await flushPromises()
    expect(fake.state.answers[0]).toMatchObject({ cardId: 1, body: { answer: 'nao_lembrei', typed: null } })
    page.unmount()
  })

  it('responde falando: o app entende, a pessoa confere e ouve a própria voz e a certa', async () => {
    fake.state.speech.available = true
    fake.state.speech.heard = 'She gave a thorough answer.'
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()

    const speakButton = () => page.find('[data-testid="rev-speak"]')
    expect(speakButton().text()).toContain('Falar')
    await speakButton().trigger('click')
    await flushPromises()
    // gravando: o botão vira "Parar", e as teclas esperam
    expect(speakButton().text()).toContain('Parar')
    expect(page.find('[data-testid="rev-recording"]').exists()).toBe(true)
    press('Enter')
    await flushPromises()
    expect(page.find('#rev-in').exists()).toBe(true)

    await speakButton().trigger('click')
    await flushPromises()
    // a gravação foi transcrita e o que o app entendeu foi para o campo
    expect(fake.state.speech.sent).toEqual([{ language: 'en', durationMs: 2500 }])
    expect((page.find('#rev-in').element as HTMLInputElement).value).toBe('She gave a thorough answer.')
    expect(page.find('[data-testid="rev-heard"]').text()).toContain('É o que o app entendeu')
    expect(speakButton().text()).toContain('Falar de novo')

    // daí em diante é como a escrita: conferir (igual à referência, sem IA)
    press('Enter')
    await flushPromises()
    expect(page.text()).toContain('Você falou')
    expect(page.find('[data-testid="rev-correction"]').text()).toContain('Igual à referência')
    // a própria gravação e logo depois a certa
    const mine = page.find('[data-testid="rev-listen-mine"]')
    expect(mine.text()).toBe('Ouvir você e a certa')
    await mine.trigger('click')
    await flushPromises()
    expect(fake.state.speech.local).toEqual(['blob:minha-fala'])
    expect(fake.state.played).toEqual(['She gave a thorough answer.'])

    press('Enter')
    await flushPromises()
    expect(fake.state.answers[0]).toMatchObject({
      cardId: 1,
      body: { answer: 'limpo', typed: 'She gave a thorough answer.', spoken: true },
    })
    // o card seguinte começa sem a fala do anterior
    expect(page.find('[data-testid="rev-heard"]').exists()).toBe(false)
    expect(speakButton().text()).toContain('Falar')
    page.unmount()
  })

  it('a nota de pronúncia: cada palavra pintada, ouvir a certa e a sua, treinar só ela', async () => {
    fake.state.speech.available = true
    fake.state.speech.pronunciation = true
    fake.state.speech.heard = 'She gave a thorough answer.'
    const word = (text: string, at: number, level: 'bem' | 'mais_ou_menos' | 'treinar', score: number) => {
      // a posição no texto: "a" não é o de "gave"
      const start = { She: 0, gave: 4, a: 9, thorough: 11, answer: 20 }[text]!
      return {
        word: text,
        start,
        end: start + text.length,
        score,
        level,
        sound: level === 'bem' ? null : { sound: 'θ', score: 9, label: 'th', tip: 'Ponha a língua entre os dentes.' },
        offsetMs: at * 300,
        durationMs: 300,
      }
    }
    fake.state.speech.grade = (text) =>
      text === 'thorough'
        ? { text, score: 92, words: [word('thorough', 0, 'bem', 92)], provider: 'azure' }
        : {
            text,
            score: 84,
            provider: 'azure',
            words: [
              word('She', 0, 'bem', 97),
              word('gave', 1, 'bem', 95),
              word('a', 2, 'bem', 96),
              word('thorough', 3, 'treinar', 40),
              word('answer', 4, 'mais_ou_menos', 75),
            ],
          }
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()

    await page.find('[data-testid="rev-speak"]').trigger('click')
    await flushPromises()
    await page.find('[data-testid="rev-speak"]').trigger('click')
    await flushPromises()
    // a mesma gravação, em WAV, vai para a nota do que o app entendeu
    expect(fake.state.speech.graded).toEqual([
      { text: 'She gave a thorough answer.', durationMs: 2500, type: 'audio/wav' },
    ])
    // só aparece depois de conferir
    expect(page.find('[data-testid="rev-pronunciation"]').exists()).toBe(false)

    press('Enter')
    await flushPromises()
    const line = page.find('[data-testid="rev-pronunciation"]')
    expect(page.text()).toContain('Como você disse')
    expect(line.text()).toContain('nota 84')
    const levels = line.findAll('button.pw').map((button) => [button.text(), button.attributes('data-level')])
    expect(levels).toEqual([
      ['She', 'bem'],
      ['gave', 'bem'],
      ['a', 'bem'],
      ['thorough', 'treinar'],
      ['answer', 'mais_ou_menos'],
    ])

    // abrir a palavra fraca já toca a certa (gerada sozinha) e mostra a dica do som
    await line.findAll('button.pw')[3]!.trigger('click')
    await flushPromises()
    expect(fake.state.played).toEqual(['thorough'])
    expect(page.find('[data-testid="rev-pron-tip"]').text()).toContain('O som th de thorough')

    // a palavra da pessoa: só o trecho dela na gravação
    await page.find('[data-testid="rev-pron-mine"]').trigger('click')
    await flushPromises()
    expect(fake.state.speech.segments).toEqual([{ src: 'blob:fala-wav', fromMs: 820, toMs: 1320 }])

    // treinar: a certa toca, a pessoa diz e ganha a nota só dela
    await page.find('[data-testid="rev-pron-train"]').trigger('click')
    await flushPromises()
    expect(fake.state.played).toEqual(['thorough', 'thorough'])
    expect(page.find('[data-testid="rev-pron-stop"]').exists()).toBe(true)
    await page.find('[data-testid="rev-pron-stop"]').trigger('click')
    await flushPromises()
    expect(fake.state.speech.graded.at(-1)).toMatchObject({ text: 'thorough' })
    expect(page.find('[data-testid="rev-pron-result"]').text()).toContain('bem')

    // é só retorno: a resposta não leva nada da nota
    press('Enter')
    await flushPromises()
    expect(fake.state.answers[0]!.body).toEqual({
      answer: 'limpo',
      typed: 'She gave a thorough answer.',
      helpUsed: false,
      hintsUsed: 0,
      elapsedMs: expect.any(Number),
      suggestedAnswer: 'limpo',
      spoken: true,
    })
    expect(page.find('[data-testid="rev-pronunciation"]').exists()).toBe(false)
    page.unmount()
  })

  it('sem nota de pronúncia no servidor, a gravação não vai para ela', async () => {
    fake.state.speech.available = true
    fake.state.speech.heard = 'She gave a thorough answer.'
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()
    await page.find('[data-testid="rev-speak"]').trigger('click')
    await flushPromises()
    await page.find('[data-testid="rev-speak"]').trigger('click')
    await flushPromises()
    press('Enter')
    await flushPromises()
    expect(fake.state.speech.graded).toEqual([])
    expect(page.text()).not.toContain('Como você disse')
    page.unmount()
  })

  it('segurar o espaço fala; corrigir escrevendo vira resposta escrita', async () => {
    fake.state.speech.available = true
    fake.state.speech.heard = 'She gave a through answer'
    // no documento: a tecla no campo sobe até a window, como no navegador
    const page = await mountSuspended(RevisaoPage, { attachTo: document.body })
    await flushPromises()

    const input = page.find('#rev-in')
    input.element.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    await flushPromises()
    expect(page.find('[data-testid="rev-recording"]').exists()).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }))
    await flushPromises()
    expect((input.element as HTMLInputElement).value).toBe('She gave a through answer')

    // o app entendeu errado: a pessoa corrige escrevendo, e a resposta passa a ser escrita
    await input.setValue('She gave a thorough answer')
    expect(page.find('[data-testid="rev-heard"]').exists()).toBe(false)
    // com algo digitado, o espaço é um espaço (não grava)
    input.element.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    await flushPromises()
    expect(page.find('[data-testid="rev-recording"]').exists()).toBe(false)

    press('Enter')
    await flushPromises()
    expect(page.text()).toContain('Você escreveu')
    expect(page.find('[data-testid="rev-listen-mine"]').exists()).toBe(false)
    press('Enter')
    await flushPromises()
    expect(fake.state.answers[0]?.body).toMatchObject({ spoken: false })
    page.unmount()
  })

  it('sem transcrição o botão some; sem crédito no meio, some e avisa', async () => {
    const off = await mountSuspended(RevisaoPage)
    await flushPromises()
    expect(off.find('[data-testid="rev-speak"]').exists()).toBe(false)
    off.unmount()

    fake.state.speech.available = true
    fake.state.speech.fail = { status: 503, code: 'sem_credito', message: 'A chave da transcrição está sem crédito.' }
    const page = await mountSuspended(RevisaoPage)
    await flushPromises()
    await page.find('[data-testid="rev-speak"]').trigger('click')
    await flushPromises()
    await page.find('[data-testid="rev-speak"]').trigger('click')
    await flushPromises()

    expect(page.find('[data-testid="rev-speak"]').exists()).toBe(false)
    expect((page.find('#rev-in').element as HTMLInputElement).value).toBe('')
    page.unmount()
  })

  it('formata o intervalo', () => {
    expect(shortInterval(10)).toBe('10 min')
    expect(shortInterval(5 * 60)).toBe('5 h')
    expect(shortInterval(4 * 24 * 60)).toBe('4 d')
    expect(waitMessage(1)).toBe('Volta em 1 minuto')
    expect(waitMessage(24 * 60)).toBe('Volta amanhã')
    expect(waitMessage(11 * 24 * 60)).toBe('Volta em 11 dias')
    expect(waitMessage(65 * 24 * 60)).toBe('Volta em 2 meses')
  })
})
