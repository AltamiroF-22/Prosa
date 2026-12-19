<script setup lang="ts">
import {
  exactAnswer,
  getLanguageAdapter,
  pronouncedWell,
  readingName,
  type PronouncedWord,
  reviewCardLabel,
  suggestionWithHelp,
  type ReviewAnswer,
  type ReviewCorrectionView,
  type ReviewItem,
  type ReviewTranslationView,
} from '@prosa/shared'
import type { SpokenPart } from '~/components/SpokenLine.vue'

useHead({ title: 'Revisão — Prosa' })

/**
 * A fila do dia: uma por idioma, misturando os baralhos. Cada frase marcada
 * num sentido vira vários cards (traduzir, cada mudança, criar), e cada card
 * traz o enunciado pronto: a revisão não espera a IA. A pessoa escreve,
 * confere e diz como saiu: limpo, travei ou não lembrei. Quem decide a data
 * de cada card é o FSRS dele, no servidor.
 */
const preferences = usePreferencesStore()
const reading = useReadingApi()
const audio = useAudio()
const toast = useToast()

const adapter = computed(() => getLanguageAdapter(preferences.language))

const items = ref<ReviewItem[]>([])
const index = ref(0)
const loading = ref(true)
const error = ref('')
const answers = ref<ReviewAnswer[]>([])

const flipped = ref(false)
const typed = ref('')
const helpUsed = ref(false)
/**
 * Quantas dicas a pessoa já pediu neste card (VUL-36). Elas vêm com o card,
 * na ordem: pedir não chama a IA nem o servidor. Depois da última, a próxima
 * ajuda é a resposta inteira (conferir).
 */
const hintsUsed = ref(0)
/** O "Pedir tradução": a palavra no sentido da frase e a frase em português. */
const translation = ref<ReviewTranslationView | null>(null)
const busy = ref<'answer' | 'help' | null>(null)
/**
 * A correção do que se escreveu, pedida ao conferir: igual à referência
 * (sem espaços nas pontas e sem maiúsculas), sai daqui mesmo; o resto vai
 * para a IA. Ela só aponta: quem diz como saiu é a pessoa.
 */
const correction = ref<ReviewCorrectionView | null>(null)
const correcting = ref(false)
const correctionError = ref('')
let startedAt = Date.now()

/**
 * Responder falando (VUL-38): "Falar" (ou segurar o espaço) grava, o
 * servidor transcreve e descarta a gravação, e o que o app entendeu vai
 * para o campo, como se a pessoa tivesse escrito. Daí em diante é igual à
 * escrita: conferir, a correção, a resposta. Sem transcrição, o botão some.
 */
const speech = useSpokenAnswer()
const {
  available: canSpeak,
  phase: speakPhase,
  heard,
  url: myTake,
  canGrade,
  pronunciation,
  grading,
  gradeError,
  wavUrl,
} = speech
/**
 * A nota de pronúncia (VUL-40): depois de conferir uma resposta falada, o
 * que a pessoa disse aparece com cada palavra pintada. Clicar numa palavra
 * toca a certa e a da pessoa, e dá para treinar só ela. Não muda a data.
 */
const practice = useWordPractice()
/** A resposta é a fala: o campo ainda tem o que o app entendeu (editar vira escrita). */
const spoken = computed(() => heard.value !== null && typed.value.trim() === heard.value)
/**
 * O primeiro contato falado na régua (VUL-52): a nota de pronúncia do que o
 * app entendeu, com todas as palavras `bem` (`pronouncedWell`). null: não
 * falou, ou não há nota (sem Azure, ou ela não veio: aí vale só o que o app
 * entendeu).
 */
const spokenVerdict = computed<'avaliando' | 'bem' | 'ainda_nao' | null>(() => {
  if (!firstContact.value || !spoken.value || !canGrade.value) return null
  if (grading.value) return 'avaliando'
  const view = pronunciation.value
  if (!view || view.text !== heard.value) return null
  return pronouncedWell(view) ? 'bem' : 'ainda_nao'
})
/** O espaço segurado começou esta gravação: soltar o espaço para. */
let holdingSpace = false

const item = computed(() => items.value[index.value] ?? null)
/**
 * O primeiro contato com a frase nova (VUL-52): a frase inteira, com o som
 * e o significado, para copiar (ou repetir em voz alta). Sem correção pela
 * IA e sem FSRS. A régua é rígida: tem que bater com a frase
 * (`adapter.matchesAnswer`) e, falada, todas as palavras saírem `bem` na
 * nota de pronúncia. Não há "seguir assim".
 */
const firstContact = computed(() => item.value?.card.kind === 'apresentar')
/** O que se mandou no primeiro contato e não bateu com a frase: o diff aparece até mudar. */
const missed = ref<string | null>(null)
/**
 * A pessoa pediu a leitura da frase no primeiro contato. Conta como ajuda
 * (`helpUsed`): a meta é largar o pinyin (ou o IPA) o quanto antes.
 */
const readingShown = ref(false)

function revealReading() {
  readingShown.value = true
  helpUsed.value = true
}
const exercise = computed(() => item.value?.exercise ?? null)
const done = computed(() => !loading.value && !error.value && index.value >= items.value.length)
const hints = computed(() => exercise.value?.hints ?? [])
const shownHints = computed(() => hints.value.slice(0, hintsUsed.value))
/**
 * No card de traduzir, a palavra (ou o trecho) é parte da resposta: fica
 * escondida, e sem o "Ouvir a palavra", até conferir.
 */
const hideTerm = computed(() => item.value?.card.kind === 'traduzir' && !flipped.value)
/** O enunciado da tradução está em português; o resto, no idioma estudado. */
const promptLang = computed(() => (item.value?.card.kind === 'traduzir' ? 'pt-BR' : adapter.value.locale))
/** Certo ou errado pela correção; null enquanto ela não chega (ou sem ela). */
const matches = computed(() => correction.value?.correct ?? null)
/** Nada digitado: não saiu nada, então só resta "não lembrei". */
const nothingTyped = computed(() => !typed.value.trim())
/**
 * As respostas que não cabem: nada digitado, só "não lembrei" vale; com
 * ajuda (dica ou tradução), "saiu limpo" fica bloqueado.
 */
const blocked = computed(() => {
  const out = new Set<ReviewAnswer>()
  if (nothingTyped.value) {
    out.add('limpo')
    out.add('travei')
  } else if (helpUsed.value) {
    out.add('limpo')
  }
  return out
})
/**
 * O botão que a correção sugere, em destaque: quem escolhe é a pessoa, e
 * Enter confirma. Com ajuda, "saiu limpo" vira "travei" (é o que valeria).
 * Nada digitado: "não lembrei". Sem correção (sem IA, ainda corrigindo),
 * nenhum.
 */
const suggested = computed<ReviewAnswer | null>(() => {
  if (nothingTyped.value) return 'nao_lembrei'
  return correction.value ? suggestionWithHelp(correction.value.suggested, helpUsed.value) : null
})
const suggestedLabel = computed(
  () => REVIEW_BUTTONS.find((button) => button.answer === suggested.value)?.label ?? null
)
/**
 * O enunciado com a palavra marcada, quando ela está nele (mudança, criar):
 * aí a palavra solta em cima seria repetida. No traduzir o enunciado é em
 * português, e a palavra fica sozinha (escondida até conferir).
 */
const promptParts = computed(() => {
  const current = item.value
  const prompt = exercise.value?.prompt
  if (!current || !prompt || current.card.kind === 'traduzir') return null
  const term = current.lexeme.term
  const at = prompt.toLowerCase().indexOf(term.toLowerCase())
  if (at < 0) return null
  return {
    before: prompt.slice(0, at),
    term: prompt.slice(at, at + term.length),
    after: prompt.slice(at + term.length),
  }
})
/** O enunciado em pedaços para a tela: a palavra do card em negrito. */
const promptLine = computed<SpokenPart[] | undefined>(() => {
  const parts = promptParts.value
  if (!parts) return undefined
  return [{ text: parts.before }, { text: parts.term, tag: 'b', testid: 'rev-term' }, { text: parts.after }]
})
/**
 * O pedido do card com a palavra-chave marcada: o nome da mudança
 * ("Passe para a negativa"), ou a palavra que começa como o tipo ("Traduza"
 * para traduzir); sem nenhuma das duas, a primeira palavra ("Escreva").
 */
const taskParts = computed(() => {
  const current = item.value
  const instruction = exercise.value?.instruction
  if (!current || !instruction) return null
  const label = reviewCardLabel(current.card).toLowerCase()
  const lower = instruction.toLowerCase()
  let at = lower.indexOf(label)
  let length = label.length
  if (at < 0) {
    const stem = lower.match(new RegExp(`\\b${label.slice(0, 5)}\\p{L}*`, 'u'))
    const first = lower.match(/^\p{L}+/u)
    const found = stem ?? first
    if (!found) return { before: '', key: instruction, after: '' }
    at = found.index ?? 0
    length = found[0].length
  }
  return {
    before: instruction.slice(0, at),
    key: instruction.slice(at, at + length),
    after: instruction.slice(at + length),
  }
})
/** O que a mudança pede, explicado (o "?"), quando o idioma tem o guia dela. */
const changeGuide = computed(() => {
  const change = item.value?.card.change
  return change ? (adapter.value.changeGuides[change] ?? null) : null
})
/**
 * A referência é a reserva da correção: aparece quando a IA não corrige
 * (nada digitado, sem IA, erro) e na resposta certa com outras palavras
 * (outra forma de dizer). Enquanto a IA corrige, espera, para não aparecer e
 * sumir em seguida.
 */
const showReference = computed(() => {
  if (!exercise.value?.reference || correcting.value) return false
  if (!typed.value.trim() || correctionError.value) return true
  const current = correction.value
  return current !== null && current.correct && !current.exact
})
/** Resposta errada: o que estava errado (vermelho) e o que a correção pôs (verde). */
const diff = computed(() => {
  const current = correction.value
  if (!current || current.correct) return null
  return answerDiff(typed.value.trim(), current.corrected, adapter.value.locale)
})
/** A correção em pedaços para a tela: o que ela pôs, em verde. */
const correctedLine = computed<SpokenPart[]>(() =>
  (diff.value?.corrected ?? []).map((piece) =>
    piece.changed ? { text: piece.text, tag: 'mark', class: 'good' } : { text: piece.text }
  )
)
/** A frase de origem depois de conferir, quando ela não está já na tela. */
const origin = computed(() => {
  const sentence = item.value?.sentence.text
  const current = exercise.value
  if (!sentence || !current || current.reference === sentence || current.prompt === sentence) return null
  return sentence
})
/**
 * O enunciado que se pode ouvir antes de conferir: só a frase a mudar, que
 * está no idioma e não entrega a resposta. O do traduzir é em português, e o
 * do criar mistura a palavra com o sentido em português.
 */
const promptAudio = computed(() => (item.value?.card.kind === 'mudanca' ? (exercise.value?.prompt ?? null) : null))
/** A correção da IA, para ouvir: só na resposta errada (na certa, ela é o que se escreveu). */
const correctedAudio = computed(() => {
  const current = correction.value
  return current && !current.correct && current.corrected ? current.corrected : null
})
const realLife = computed(() => (item.value ? adapter.value.realLifeUrl(item.value.lexeme.term) : null))
/** Com ajuda, "saiu limpo" conta como "travei": o intervalo mostrado acompanha. */
const intervalOf = (answer: ReviewAnswer) => {
  const intervals = item.value!.intervals
  return helpUsed.value && answer === 'limpo' ? intervals.travei : intervals[answer]
}
/** Embaixo de cada botão: quando o card volta, ou por que a resposta não vale agora. */
function whenLabel(answer: ReviewAnswer) {
  if (!blocked.value.has(answer)) return `volta em ${shortInterval(intervalOf(answer))}`
  return nothingTyped.value ? 'nada digitado' : 'não vale com ajuda'
}
const clean = computed(() => answers.value.filter((answer) => answer === 'limpo').length)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const view = await reading.review(preferences.language)
    items.value = view.items
    index.value = 0
    answers.value = []
    resetCard()
  } catch (cause) {
    error.value = apiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

function resetCard() {
  // o som de um card não continua no seguinte (nem o "você e a certa" emenda)
  listening++
  audio.stop()
  speech.reset()
  practice.reset()
  holdingSpace = false
  flipped.value = false
  typed.value = ''
  helpUsed.value = false
  hintsUsed.value = 0
  translation.value = null
  correction.value = null
  correcting.value = false
  correctionError.value = ''
  missed.value = null
  readingShown.value = false
  startedAt = Date.now()
}

function flip() {
  if (!item.value || firstContact.value || flipped.value || speakPhase.value !== 'idle') return
  flipped.value = true
  void correct()
}

async function correct() {
  const current = item.value
  const text = typed.value.trim()
  if (!current || !text) return
  if (exactAnswer(current.exercise.reference, text)) {
    correction.value = { exact: true, correct: true, corrected: text, mistakes: [], tip: '', suggested: 'limpo' }
    return
  }
  correcting.value = true
  try {
    const result = await reading.correct(current.card.id, text)
    if (item.value === current) correction.value = result
  } catch (cause) {
    if (item.value === current) correctionError.value = apiErrorMessage(cause)
  } finally {
    if (item.value === current) correcting.value = false
  }
}

async function answer(value: ReviewAnswer) {
  const current = item.value
  if (!current || !flipped.value || busy.value || blocked.value.has(value)) return
  busy.value = 'answer'
  try {
    await reading.answer(current.card.id, {
      answer: value,
      typed: typed.value.trim() || null,
      helpUsed: helpUsed.value,
      hintsUsed: hintsUsed.value,
      elapsedMs: Date.now() - startedAt,
      // a sugestão como a correção deu: fica ao lado da escolhida, para comparar
      suggestedAnswer: correction.value?.suggested ?? null,
      // falar conta igual a escrever; fica só o registro (a gravação não)
      spoken: spoken.value,
    })
    toast.add({ title: waitMessage(intervalOf(value)) })
    answers.value.push(value)
    index.value++
    resetCard()
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    busy.value = null
  }
}

/**
 * O primeiro contato: copiou (ou repetiu) a frase. Se bate, segue; se não,
 * mostra o que ficou diferente, e a pessoa corrige ou segue assim (o
 * "Seguir assim", ou Enter de novo sem mudar nada). Nada digitado não
 * segue: é produção, não só olhar.
 */
async function submitCopy() {
  const current = item.value
  const text = typed.value.trim()
  if (!current || !firstContact.value || !text || busy.value || speakPhase.value !== 'idle') return
  const sentence = current.exercise.reference ?? current.sentence.text
  if (!adapter.value.matchesAnswer(sentence, text)) {
    missed.value = text
    return
  }
  // falou: espera a nota, e só segue com todas as palavras bem
  if (spokenVerdict.value === 'avaliando' || spokenVerdict.value === 'ainda_nao') return
  busy.value = 'answer'
  try {
    await reading.copy(current.card.id, {
      typed: text,
      spoken: spoken.value,
      helpUsed: helpUsed.value,
      elapsedMs: Date.now() - startedAt,
    })
    toast.add({ title: 'Amanhã esta frase volta para você traduzir.' })
    answers.value.push('limpo')
    index.value++
    resetCard()
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    busy.value = null
  }
}

/**
 * Ajuda antes de virar: conta no card do sentido e marca a resposta, em que
 * "saiu limpo" passa a valer "travei". A tradução é a da palavra no sentido
 * da frase e a da frase inteira (não a da definição do sentido).
 */
async function askTranslation() {
  const current = item.value
  if (!current || busy.value) return
  busy.value = 'help'
  try {
    translation.value = await reading.reviewTranslation(current.card.id)
    helpUsed.value = true
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    busy.value = null
  }
}

/**
 * Travou: a próxima dica, uma de cada vez. Toda dica conta como ajuda
 * ("saiu limpo" vale "travei"). Sem dica sobrando, a próxima ajuda é a
 * resposta inteira: é o mesmo que conferir.
 */
function askHint() {
  if (!item.value || flipped.value) return
  if (hintsUsed.value >= hints.value.length) {
    flip()
    return
  }
  hintsUsed.value++
  helpUsed.value = true
}

/**
 * A frase que está tocando (sem os espaços das pontas) e a palavra falada
 * nela, como no leitor: a cada quadro, o tempo do áudio diz a palavra.
 */
const speaking = ref<string | null>(null)
const spokenWord = useSpokenWord()
/** Muda a cada listen(): o fim de um som antigo não apaga o destaque do novo. */
let listening = 0

async function listen(text: string, options: { slow?: boolean; word?: boolean } = {}) {
  const mine = ++listening
  spokenWord.clear()
  const said = text.trim()
  speaking.value = options.word ? null : said
  const ended = () => {
    if (mine !== listening) return
    speaking.value = null
    spokenWord.clear()
  }
  const result = options.word
    ? await audio.playWord(text, adapter.value, { slow: options.slow })
    : await audio.playTimed(said, adapter.value, {
        slow: options.slow,
        onTimed: (clip, player) => {
          if (mine === listening) spokenWord.follow(clip, player)
        },
        onEnd: ended,
      })
  const message = audio.notice(adapter.value, result)
  if (message) toast.add({ title: message, color: 'neutral' })
}

/**
 * Grava a resposta e põe no campo o que o app entendeu. Se entendeu errado,
 * a pessoa fala de novo (ou corrige escrevendo).
 */
async function speak() {
  const current = item.value
  if (!current || flipped.value || busy.value || speakPhase.value !== 'idle') return
  listening++
  audio.stop()
  const text = await speech.record(adapter.value.code)
  if (text !== null && item.value === current && !flipped.value) typed.value = text
}

/** O botão "Falar": começa; gravando, para (e transcreve). */
function toggleSpeak() {
  holdingSpace = false
  if (speakPhase.value === 'recording') speech.stop()
  else void speak()
}

/** A gravação que vai como resposta toca primeiro; a certa vem logo depois (como no shadowing). */
const afterMine = computed(() => correctedAudio.value ?? exercise.value?.reference ?? null)

function listenMineThenRight() {
  const url = myTake.value
  if (!url) return
  const mine = ++listening
  speaking.value = null
  spokenWord.clear()
  void audio.playLocal(url, {
    onEnd: () => {
      // outro som passou na frente (ou mudou de card): não emenda
      if (mine === listening && afterMine.value) void listen(afterMine.value)
    },
  })
}

/** A palavra certa, gerada sozinha (nunca recortada de uma frase). */
function hearRightWord(word: PronouncedWord) {
  void listen(word.word, { word: true })
}

/** Só a palavra da pessoa, recortada da gravação dela (o WAV, na aba), com uma folga. */
function hearMyWord(word: PronouncedWord) {
  const url = wavUrl.value
  if (!url) return
  listening++
  speaking.value = null
  spokenWord.clear()
  void audio.playLocal(url, {
    fromMs: Math.max(0, word.offsetMs - 80),
    toMs: word.offsetMs + word.durationMs + 120,
  })
}

/** Um shadowing curto: a palavra certa toca, e logo depois a pessoa diz e ganha a nota. */
async function trainWord(word: PronouncedWord, key: string) {
  const current = item.value
  listening++
  speaking.value = null
  spokenWord.clear()
  await new Promise<void>((resolve) => {
    void audio.playWord(word.word, adapter.value, { onEnd: resolve })
  })
  if (item.value !== current) return
  await practice.practice(key, word.word, adapter.value.code)
}

/**
 * Segurar o espaço fala (soltar para). Não vale num botão (o espaço é dele)
 * nem com algo digitado no campo (aí é um espaço mesmo).
 */
function holdsSpace(event: KeyboardEvent) {
  if (event.key !== ' ' || !item.value || flipped.value || !canSpeak.value || busy.value) return false
  const target = event.target as HTMLElement | null
  if (target?.closest('button, a, [role="menuitem"]')) return false
  if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return !typed.value
  return true
}

function onKeyUp(event: KeyboardEvent) {
  if (event.key !== ' ' || !holdingSpace) return
  holdingSpace = false
  event.preventDefault()
  if (speakPhase.value === 'recording') speech.stop()
}

/** A palavra falada em `text`, se é ela que está tocando (a tela pode ter espaços nas pontas). */
function spokenIn(text: string | null | undefined) {
  const word = spokenWord.spoken.value
  if (!text || !word || speaking.value === null || text.trim() !== speaking.value) return null
  const lead = text.length - text.trimStart().length
  return { start: word.start + lead, end: word.end + lead }
}

function onKey(event: KeyboardEvent) {
  if (!item.value || busy.value) return
  if (holdsSpace(event)) {
    event.preventDefault()
    if (!event.repeat && speakPhase.value === 'idle') {
      holdingSpace = true
      void speak()
    }
    return
  }
  // gravando ou transcrevendo: as teclas esperam
  if (speakPhase.value !== 'idle') return
  // Enter e espaço num botão da nota de pronúncia são do botão
  if ((event.key === 'Enter' || event.key === ' ') && (event.target as HTMLElement | null)?.closest?.('.pron')) {
    return
  }
  if (event.key === 'Enter' && !flipped.value) {
    // Enter no meio de uma composição (pinyin → caractere) é do teclado, não da tela
    if (event.isComposing) return
    // num botão, o Enter é dele (ouvir, treinar a palavra)
    if (firstContact.value && (event.target as HTMLElement | null)?.closest?.('button')) return
    event.preventDefault()
    if (firstContact.value) void submitCopy()
    else flip()
    return
  }
  // depois de conferir, Enter confirma a sugestão (segurar a tecla não confirma)
  if (event.key === 'Enter' && flipped.value && suggested.value && !event.repeat) {
    event.preventDefault()
    void answer(suggested.value)
    return
  }
  const button = REVIEW_BUTTONS.find((entry) => entry.key === event.key)
  if (flipped.value && button) {
    event.preventDefault()
    void answer(button.answer)
  }
}

// o campo de resposta já vem com o cursor, como no protótipo
watch([index, exercise, flipped], async () => {
  await nextTick()
  if (!flipped.value) document.querySelector<HTMLInputElement>('#rev-in')?.focus()
})

onMounted(() => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('keyup', onKeyUp)
  void speech.load()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('keyup', onKeyUp)
  listening++
  audio.stop()
})

watch(() => preferences.language, load, { immediate: true })
</script>

<template>
  <section>
    <div class="rev-wrap">
      <p v-if="error" role="alert" class="text-sm text-error">
        {{ error }}
      </p>
      <p v-else-if="loading" class="text-fumaca">
        Montando a fila…
      </p>

      <div v-else-if="items.length === 0" class="empty">
        <p class="empty-title">
          Nada para revisar em {{ adapter.label }} agora.
        </p>
        <!-- de onde vêm os exercícios (VUL-51): quem chega aqui vazio sabe o que fazer -->
        <p class="empty-how">
          Os exercícios nascem do que você marca no leitor. Cada palavra marcada vira
          exercícios com a frase em que ela apareceu: traduzir, mudar a frase e criar uma sua.
          O que você já revisou volta aqui no dia certo.
        </p>
        <UButton to="/leitor" icon="i-lucide-book-open">
          Ler e marcar palavras
        </UButton>
      </div>

      <div v-else-if="done" class="rev-done">
        <div class="lbl">
          Fila encerrada
        </div>
        <h2>{{ items.length }} de {{ items.length }}</h2>
        <p class="mute">
          {{ clean }} {{ clean === 1 ? 'saiu limpa' : 'saíram limpas' }}. As outras voltam antes.
        </p>
        <p class="mute">
          O que você não lembrou volta ainda hoje, em minutos.
        </p>
        <UButton class="again" @click="load">
          Ver se voltou algum card
        </UButton>
      </div>

      <template v-else-if="item">
        <div class="rev-top">
          <span class="chip" data-testid="rev-pos">{{ Math.min(index + 1, items.length) }} / {{ items.length }}</span>
        </div>
        <article class="rev-card" :data-card="item.card.id">
          <!-- A tarefa do card: o pedido, com a palavra-chave (futuro, negativa…) no marca-texto -->
          <p v-if="taskParts" class="task" :class="`task-${item.card.kind}`">
            {{ taskParts.before }}<mark data-testid="rev-kind">{{ taskParts.key }}</mark>{{ taskParts.after }}
            <UPopover v-if="changeGuide" :content="{ side: 'bottom', align: 'start' }">
              <button
                type="button"
                class="about"
                :aria-label="`O que é: ${taskParts.key}`"
                title="O que é isso?"
                data-testid="rev-change-help"
              >
                ?
              </button>
              <template #content>
                <div class="guide" data-testid="rev-change-guide">
                  <span class="lbl">{{ reviewCardLabel(item.card) }}</span>
                  <p class="guide-what">
                    {{ changeGuide.what }}
                  </p>
                  <p class="guide-how">
                    {{ changeGuide.how }}
                  </p>
                  <p class="guide-ex" :lang="adapter.locale">
                    <span>{{ changeGuide.example.from }}</span>
                    <span class="arrow" aria-hidden="true">→</span>
                    <b>{{ changeGuide.example.to }}</b>
                  </p>
                </div>
              </template>
            </UPopover>
          </p>

          <!-- O primeiro contato (VUL-52): a frase inteira, com o som e o significado, para copiar -->
          <template v-if="firstContact">
          <FirstContactCard
            v-model="typed"
            :item="item"
            :locale="adapter.locale"
            :reading-label="readingName(adapter)"
            :show-reading="readingShown"
            :spoken="spokenIn(item.sentence.text)"
            :missed="missed"
            :can-speak="canSpeak"
            :recording="speakPhase === 'recording'"
            :heard="spoken"
            @listen="(text, options) => listen(text, options)"
            @reveal="revealReading"
          />
          <!-- Repetiu em voz alta: a nota de cada palavra, e só segue com todas bem -->
          <div v-if="spoken && canGrade" class="tf fix first-pron" aria-live="polite">
            <label class="ref">Como você disse</label>
            <PronunciationLine
              v-if="pronunciation && pronunciation.text === heard"
              :view="pronunciation"
              :lang="adapter.locale"
              :practice-phase="practice.phase.value"
              :practiced="practice.result.value"
              :can-hear-mine="Boolean(wavUrl)"
              @hear-right="hearRightWord"
              @hear-mine="hearMyWord"
              @train="trainWord"
              @stop-train="practice.stop"
              @select="practice.reset"
            />
            <p v-if="grading" class="mute pron-wait" data-testid="rev-pron-wait">
              Avaliando a pronúncia…
            </p>
            <p v-else-if="gradeError" class="mute pron-wait">
              {{ gradeError }} Vale o que o app entendeu.
            </p>
            <p v-if="spokenVerdict === 'bem'" class="verdict" data-testid="rev-first-verdict">
              <span aria-hidden="true">✓</span> Saiu bem: todas as palavras certas. Enter segue.
            </p>
            <p v-else-if="spokenVerdict === 'ainda_nao'" class="not-yet" data-testid="rev-first-verdict">
              Ainda não. Só segue com todas as palavras bem: toque nas marcadas, ouça a certa,
              treine e fale a frase de novo.
            </p>
          </div>
          </template>

          <template v-else>
          <!-- A palavra solta só quando ela não está no enunciado (lá ela vem marcada) -->
          <div
            v-if="!promptParts"
            class="term"
            :class="{ long: item.lexeme.term.length > 24 }"
            :lang="adapter.locale"
            data-testid="rev-term"
          >
            <span v-if="hideTerm" class="faint" title="Aparece depois de conferir">？</span>
            <template v-else>
              {{ item.lexeme.term }}
            </template>
          </div>
          <div v-if="flipped && item.reading" class="ipa">
            {{ item.reading }}
          </div>

          <template v-if="exercise">
            <p class="sent" :class="{ main: promptParts }" :lang="promptLang" data-testid="rev-prompt">
              <SpokenLine :text="exercise.prompt" :spoken="spokenIn(exercise.prompt)" :parts="promptLine" />
            </p>
            <!-- Antes de conferir, só o que não entrega a resposta -->
            <div v-if="!flipped && (promptAudio || !hideTerm)" class="acts listen-before">
              <ListenPair
                v-if="promptAudio"
                label="Ouvir a frase"
                @play="(slow) => listen(promptAudio!, { slow })"
              />
              <ListenPair
                v-if="!hideTerm"
                label="Ouvir a palavra"
                @play="(slow) => listen(item!.lexeme.term, { slow, word: true })"
              />
            </div>

            <div v-if="!flipped" class="tf">
              <label for="rev-in">Sua resposta</label>
              <input
                id="rev-in"
                v-model="typed"
                type="text"
                autocomplete="off"
                spellcheck="false"
                :lang="adapter.locale"
                :placeholder="canSpeak ? 'digite aqui, ou fale' : 'digite aqui'"
              >
              <p v-if="speakPhase === 'recording'" class="heard live" data-testid="rev-recording" aria-live="polite">
                <span class="dot" aria-hidden="true" /> Gravando… fale a resposta e solte o espaço (ou aperte Parar).
              </p>
              <p v-else-if="spoken" class="heard" data-testid="rev-heard" aria-live="polite">
                É o que o app entendeu. Se não foi isso, fale de novo (ou corrija escrevendo). Enter confere.
              </p>
              <!-- Travou? Dicas aos poucos; depois da última, a resposta inteira (conferir) -->
              <div v-if="shownHints.length > 0" class="hints" data-testid="rev-hints" aria-live="polite">
                <div v-for="hint in shownHints" :key="hint.kind" class="tip" :class="`hint-${hint.kind}`">
                  <span class="lbl">{{ HINT_LABELS[hint.kind] }}</span>
                  <span :lang="hint.kind === 'gramatica' ? 'pt-BR' : adapter.locale">{{ hint.text }}</span>
                </div>
              </div>
            </div>
            <div v-else class="tf">
              <label>{{ spoken ? 'Você falou' : 'Você escreveu' }}</label>
              <div
                class="tf-out"
                :class="{ right: matches === true, wrong: matches === false }"
                :lang="adapter.locale"
                data-testid="rev-typed"
              >
                <template v-if="diff">
                  <template v-for="(piece, at) in diff.typed" :key="at">
                    <mark v-if="piece.changed" class="bad">{{ piece.text }}</mark>
                    <span v-else>{{ piece.text }}</span>
                  </template>
                </template>
                <SpokenLine v-else-if="typed.trim()" :text="typed.trim()" :spoken="spokenIn(typed)" />
                <span v-else class="faint">— nada digitado —</span>
              </div>
              <!-- A correção: sem IA quando é igual à referência -->
              <div v-if="typed.trim()" class="fix" data-testid="rev-correction" aria-live="polite">
                <p v-if="correcting" class="mute">
                  Corrigindo…
                </p>
                <p v-else-if="correctionError" class="mute">
                  {{ correctionError }}
                </p>
                <template v-else-if="correction">
                  <p v-if="correction.correct" class="verdict">
                    <span aria-hidden="true">✓</span>
                    <template v-if="correction.exact">
                      Igual à referência.
                    </template>
                    <template v-else>
                      Está certo{{ exercise.reference ? ', mesmo diferente da referência' : '' }}.
                    </template>
                  </p>
                  <template v-else>
                    <label class="ref">Correção</label>
                    <div class="tf-out" :lang="adapter.locale" data-testid="rev-corrected">
                      <SpokenLine
                        :text="correction.corrected"
                        :spoken="spokenIn(correction.corrected)"
                        :parts="correctedLine"
                      />
                    </div>
                    <ol v-if="correction.mistakes.length > 0" class="mistakes" data-testid="rev-mistakes">
                      <li v-for="(mistake, at) in correction.mistakes" :key="at">
                        <span class="num" aria-hidden="true">{{ at + 1 }}</span>
                        <span v-if="mistake.wrong || mistake.right" class="pair" :lang="adapter.locale">
                          <s v-if="mistake.wrong" class="bad">{{ mistake.wrong }}</s>
                          <span v-else class="gap">faltou</span>
                          <span class="arrow" aria-hidden="true">→</span>
                          <mark v-if="mistake.right" class="good">{{ mistake.right }}</mark>
                          <span v-else class="gap">tirar</span>
                        </span>
                        <span class="why">{{ mistake.why }}</span>
                      </li>
                    </ol>
                  </template>
                  <div v-if="correction.tip" class="tip" data-testid="rev-tip">
                    <span class="lbl">dica</span>
                    {{ correction.tip }}
                  </div>
                </template>
              </div>
              <!-- A nota de pronúncia (VUL-40): só da resposta falada, e só retorno -->
              <template v-if="spoken && canGrade">
                <label class="ref">Como você disse</label>
                <PronunciationLine
                  v-if="pronunciation"
                  :view="pronunciation"
                  :lang="adapter.locale"
                  :practice-phase="practice.phase.value"
                  :practiced="practice.result.value"
                  :can-hear-mine="Boolean(wavUrl)"
                  @hear-right="hearRightWord"
                  @hear-mine="hearMyWord"
                  @train="trainWord"
                  @stop-train="practice.stop"
                  @select="practice.reset"
                />
                <p v-else-if="grading" class="mute pron-wait" data-testid="rev-pron-wait">
                  Avaliando a pronúncia…
                </p>
                <p v-else-if="gradeError" class="mute pron-wait">
                  {{ gradeError }}
                </p>
              </template>
              <template v-if="showReference">
                <label class="ref">Referência</label>
                <div class="tf-out" :lang="adapter.locale" data-testid="rev-reference">
                  <SpokenLine :text="exercise.reference!" :spoken="spokenIn(exercise.reference)" />
                </div>
              </template>
              <p v-else-if="!exercise.reference" class="mute note">
                Sem gabarito: releia o que escreveu, confira se a palavra está no sentido certo e
                diga com sinceridade como saiu.
              </p>
              <p v-if="origin" class="origin" :lang="adapter.locale">
                <span class="lbl">frase de origem</span>
                <SpokenLine :text="origin" :spoken="spokenIn(origin)" />
              </p>
            </div>
          </template>

          <!-- Ajuda sob pedido, antes de virar: conta no card -->
          <div v-if="!flipped && exercise" class="help">
            <UButton
              v-if="hints.length > 0"
              size="xs"
              variant="ghost"
              icon="i-lucide-lightbulb"
              data-testid="rev-hint"
              @click="askHint"
            >
              <template v-if="hintsUsed < hints.length">
                Pedir dica <span class="count">{{ hintsUsed + 1 }} de {{ hints.length }}</span>
              </template>
              <template v-else>
                Ver a resposta
              </template>
            </UButton>
            <UButton size="xs" variant="ghost" :loading="busy === 'help'" @click="askTranslation">
              Pedir tradução
            </UButton>
            <span v-if="!translation && !helpUsed" class="faint">a ajuda fica contada: com ela, “saiu limpo” vale “travei”</span>
            <div v-if="translation" class="help-translation" data-testid="rev-translation">
              <p>
                <b :lang="adapter.locale">{{ translation.term.text }}</b>
                →
                {{ translation.term.translation ?? 'a tradução da palavra não veio agora' }}
              </p>
              <p v-if="translation.sentence" class="help-sentence">{{ translation.sentence }}</p>
            </div>
          </div>

          <!-- Ouvir, numa linha só -->
          <div v-if="flipped" class="acts listen">
            <!-- A própria gravação e logo depois a versão certa, como no shadowing -->
            <UButton
              v-if="spoken && myTake"
              size="sm"
              variant="outline"
              icon="i-lucide-audio-lines"
              data-testid="rev-listen-mine"
              @click="listenMineThenRight"
            >
              {{ afterMine ? 'Ouvir você e a certa' : 'Ouvir você' }}
            </UButton>
            <ListenPair
              v-if="correctedAudio"
              label="Ouvir a correção"
              @play="(slow) => listen(correctedAudio!, { slow })"
            />
            <ListenPair
              v-if="exercise?.reference"
              label="Ouvir a referência"
              @play="(slow) => listen(exercise!.reference!, { slow })"
            />
            <ListenPair
              v-if="item.sentence && item.sentence.text !== exercise?.reference"
              label="Ouvir a frase"
              @play="(slow) => listen(item!.sentence.text, { slow })"
            />
            <UButton
              v-if="realLife"
              size="sm"
              variant="ghost"
              trailing-icon="i-lucide-external-link"
              :to="realLife"
              target="_blank"
              rel="noopener noreferrer"
            >
              Ouvir na vida real
            </UButton>
          </div>
          </template>

          <div class="prov">
            <span :lang="adapter.locale">{{ item.deck ?? 'sem baralho' }}</span>
            <template v-if="firstContact">
              · frase nova: amanhã ela volta para você traduzir
            </template>
            <template v-else>
              · travou {{ item.card.lapses }}× · pediu ajuda {{ item.card.helpReveals }}×
            </template>
            <span v-if="hintsUsed > 0" data-testid="rev-hints-used">
              · {{ hintsUsed }} de {{ hints.length }} {{ hints.length === 1 ? 'dica' : 'dicas' }} agora
            </span>
          </div>
        </article>

        <!-- A sugestão da correção: só destaca um botão, quem escolhe é a pessoa -->
        <p v-if="flipped && suggestedLabel" class="suggest" data-testid="rev-suggested" aria-live="polite">
          <template v-if="nothingTyped">
            Nada digitado: fica como <b>{{ suggestedLabel }}</b>. Enter confirma.
          </template>
          <template v-else>
            A correção sugere <b>{{ suggestedLabel }}</b>. Enter confirma; se discordar, escolha outro.
            <template v-if="blocked.has('limpo')">
              Com ajuda, “saiu limpo” não vale.
            </template>
          </template>
        </p>
        <div v-if="flipped" class="rev-acts">
          <UButton
            v-for="button in REVIEW_BUTTONS"
            :key="button.answer"
            :variant="(suggested ?? (blocked.has('limpo') ? 'travei' : 'limpo')) === button.answer ? 'solid' : 'outline'"
            :class="{ suggested: suggested === button.answer }"
            :data-suggested="suggested === button.answer || undefined"
            :disabled="busy === 'answer' || blocked.has(button.answer)"
            :data-blocked="blocked.has(button.answer) || undefined"
            class="ans"
            @click="answer(button.answer)"
          >
            <span class="ans-main">
              <UIcon v-if="suggested === button.answer" name="i-lucide-sparkles" aria-hidden="true" />
              {{ button.label }}
            </span>
            <!-- quando o card volta com esta resposta (ou por que ela não vale agora) e a tecla -->
            <span class="ans-meta">
              <span data-testid="rev-when">{{ whenLabel(button.answer) }}</span>
              <span v-if="!blocked.has(button.answer)" class="kbd">
                {{ suggested === button.answer ? 'enter' : button.key }}
              </span>
            </span>
          </UButton>
        </div>
        <div v-else class="rev-acts left">
          <UButton
            v-if="firstContact"
            variant="outline"
            :disabled="speakPhase !== 'idle' || busy === 'answer' || !typed.trim() || spokenVerdict === 'avaliando' || spokenVerdict === 'ainda_nao'"
            data-testid="rev-copy"
            @click="submitCopy"
          >
            Pronto <span class="kbd">enter</span>
          </UButton>
          <UButton v-else variant="outline" :disabled="speakPhase !== 'idle'" @click="flip">
            Conferir <span class="kbd">enter</span>
          </UButton>
          <!-- Responder falando: só com microfone e transcrição (senão, a resposta é escrita) -->
          <UButton
            v-if="canSpeak"
            :variant="speakPhase === 'recording' ? 'solid' : 'outline'"
            :color="speakPhase === 'recording' ? 'error' : undefined"
            :icon="speakPhase === 'recording' ? 'i-lucide-square' : 'i-lucide-mic'"
            :loading="speakPhase === 'transcribing'"
            :aria-pressed="speakPhase === 'recording'"
            data-testid="rev-speak"
            @click="toggleSpeak"
          >
            <template v-if="speakPhase === 'recording'">
              Parar
            </template>
            <template v-else-if="speakPhase === 'transcribing'">
              Entendendo…
            </template>
            <template v-else>
              {{ heard !== null ? 'Falar de novo' : 'Falar' }}
              <span class="kbd">segure espaço</span>
            </template>
          </UButton>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
/* a Revisão vazia (VUL-51): de onde vêm os exercícios e o caminho para o leitor */
.empty-title { font-size: 1rem; color: var(--tinta); }
.empty-how { max-width: 30rem; margin: 10px auto 18px; font-size: 0.8125rem; line-height: 1.6; }
.rev-wrap { max-width: min(62rem, 100%); margin: 0 auto; }
.rev-top { display: flex; justify-content: flex-end; margin-bottom: 8px; }
.rev-card {
  background: var(--sup); border: 1px solid var(--nevoa); border-radius: 16px; padding: 34px;
  min-height: 290px; display: flex; flex-direction: column;
}
/*
 * a tarefa: o pedido, com a palavra-chave passada no marca-texto (pontas tortas, como a caneta);
 * a cor diz o tipo: traduzir azul, mudança lilás, criar verde-água, primeiro contato amarelo
 */
.task { font-size: 0.9375rem; color: var(--chumbo); margin-bottom: 12px; }
.task mark {
  --marca: var(--mk-sel);
  color: var(--mk-ink); font-weight: 500; padding: .05em .3em; margin: 0 -.05em;
  background: linear-gradient(100deg, transparent .6%, var(--marca) 2.5%, var(--marca) 96%, transparent 99%);
  border-radius: .7em .25em .8em .3em; box-decoration-break: clone; -webkit-box-decoration-break: clone;
}
.task-traduzir mark { --marca: var(--mk-sabida); }
.task-mudanca mark { --marca: var(--mk-fala); }
.task-criar mark { --marca: var(--capa-7); }
/* o primeiro contato (VUL-52): o amarelo da marca do leitor, de onde a frase veio */
.task-apresentar mark { --marca: var(--mk-user); }
/* a nota da frase repetida no primeiro contato: o que falta para seguir */
.first-pron .verdict { margin-top: 10px; }
.first-pron .not-yet {
  margin-top: 10px; padding: 8px 12px; border-radius: 10px; background: var(--mk-erro);
  color: var(--mk-ink); font-size: 0.8125rem; line-height: 1.5;
}
/* o "?" no fim do pedido: o que é a mudança, como se faz e um exemplo */
.about {
  display: inline-grid; place-items: center; vertical-align: .1em; margin-left: 6px;
  width: 1.25rem; height: 1.25rem; border-radius: 50%; border: 1px solid var(--nevoa);
  background: var(--papel); color: var(--fumaca); cursor: pointer;
  font-family: var(--font-mono); font-size: 0.6875rem; line-height: 1;
}
.about:hover, .about[data-state='open'] { border-color: var(--tinta); color: var(--tinta); }
.guide { max-width: 26rem; padding: 14px 16px; font-size: 0.8125rem; line-height: 1.55; }
.guide-what { margin-top: 6px; color: var(--tinta); font-weight: 500; }
.guide-how { margin-top: 6px; color: var(--chumbo); }
.guide-ex {
  margin-top: 10px; padding: 8px 10px; border-radius: 8px; background: var(--areia);
  display: flex; flex-wrap: wrap; gap: 4px 8px; color: var(--chumbo);
}
.guide-ex b { color: var(--tinta); font-weight: 500; }
.guide-ex .arrow { color: var(--cinza); }
.term { font-size: clamp(2.1rem, 3vw, 4rem); font-weight: 500; letter-spacing: -.04em; line-height: 1.1; }
.ipa { font-family: var(--font-mono); font-size: 1rem; color: var(--cinza); margin-top: 10px; }
.sent { font-size: 1.0625rem; line-height: 1.6; margin-top: 16px; color: var(--chumbo); }
.sent :deep(b) { color: var(--tinta); font-weight: 500; box-shadow: inset 0 -2px 0 var(--tinta); }
.term.long { font-size: clamp(1.5rem, 2vw, 2.4rem); letter-spacing: -.03em; }
/* o enunciado com a palavra marcada faz o papel do título */
.sent.main { font-size: clamp(1.35rem, 1.7vw, 2rem); line-height: 1.35; margin-top: 4px; color: var(--tinta); letter-spacing: -.02em; }
.sent.main :deep(b) { box-shadow: inset 0 -.12em 0 var(--mk-user); background: var(--mk-user); color: var(--mk-ink); border-radius: 4px; padding: 0 .12em; font-weight: 500; }
.faint { color: var(--cinza); }
.mute { color: var(--fumaca); }
.mono { font-family: var(--font-mono); }
.note { font-size: 0.8125rem; margin-top: 12px; }
.wait { margin-top: 18px; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }

.tf { margin-top: 18px; }
.tf label {
  display: block; font-family: var(--font-mono); font-size: 0.6562rem; letter-spacing: .12em;
  text-transform: uppercase; color: var(--cinza); margin-bottom: 8px;
}
.tf label.ref { margin-top: 14px; }
.tf input {
  width: 100%; height: 3em; padding: 0 1em; border-radius: 12px; border: 1px solid var(--nevoa);
  background: var(--papel); color: var(--tinta); font-size: 0.9375rem; outline: none;
}
.tf input:focus { border-color: var(--tinta); }
.tf-out {
  padding: .75em 1em; border-radius: 12px; border: 1px solid var(--nevoa); background: var(--papel);
  font-size: .95rem; line-height: 1.5; min-height: 2.8em;
}
.tf-out.ok { border-color: var(--tinta); }
.tf-out.no { border-style: dashed; border-color: var(--chumbo); }
/*
 * A correção: as caixas ficam no fundo do papel; só o trecho ganha cor, vermelho pastel no que
 * estava errado e verde no que a correção pôs. A borda diz se acertou (verde) ou errou (vermelho).
 */
.tf-out.right { border-color: var(--mk-verde-forte); }
.tf-out.wrong { border-color: var(--mk-erro-forte); }
.tf-out :deep(mark), .mistakes mark, .mistakes s { color: var(--mk-ink); border-radius: 4px; padding: 1px 3px; }
.tf-out mark.bad, .mistakes .bad {
  background: var(--mk-erro); box-shadow: inset 0 -2px 0 var(--mk-erro-forte);
  text-decoration: line-through; text-decoration-color: rgb(0 0 0 / .4);
}
.tf-out :deep(mark.good), .mistakes .good { background: var(--mk-verde); box-shadow: inset 0 -2px 0 var(--mk-verde-forte); }
.fix { margin-top: 10px; font-size: 0.875rem; }
.fix .verdict {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
  background: var(--mk-verde); color: var(--mk-ink); font-weight: 500; font-size: 0.8125rem;
}
.mistakes { list-style: none; margin: 10px 0 0; padding: 0; border-top: 1px solid var(--nevoa); }
/* cada erro numa linha: o par (errado → certo) e o motivo logo depois, quebrando como texto */
.mistakes li {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px;
  padding: 8px 2px; border-bottom: 1px solid var(--nevoa);
}
.mistakes .pair { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 6px; flex: 0 1 auto; }
.mistakes .why { flex: 1 1 16rem; }
.mistakes .arrow { color: var(--cinza); }
.mistakes .gap { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--cinza); }
.mistakes .why { color: var(--chumbo); line-height: 1.5; }
/* o número de cada erro, numa bolinha */
.mistakes .num {
  flex: 0 0 auto; align-self: flex-start; display: inline-grid; place-items: center;
  width: 1.35rem; height: 1.35rem; border-radius: 50%; margin-top: .05rem;
  background: var(--mk-erro); color: var(--mk-ink); font-family: var(--font-mono); font-size: 0.6875rem; font-weight: 600;
}
/* os "Ouvir": com folga das linhas de cima e de baixo */
.listen { margin: 22px 0 20px; gap: 10px; }
.listen-before { gap: 10px; }
.origin { margin-top: 14px; font-size: 0.875rem; color: var(--fumaca); }
/* a resposta falada: gravando (o ponto pulsa) e o que o app entendeu */
.heard { margin-top: 8px; font-size: 0.8125rem; color: var(--fumaca); display: flex; align-items: center; gap: 8px; }
.heard .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mk-erro-forte); animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .3; } }
@media (prefers-reduced-motion: reduce) { .heard .dot { animation: none; } }
.origin .lbl { display: block; margin-bottom: 4px; }
.pron-wait { font-size: 0.8125rem; }

.help { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 16px; font-size: 0.75rem; }
.help-translation { flex-basis: 100%; display: grid; gap: 4px; padding: 0 10px; color: var(--tinta); font-size: 0.8125rem; }
.help-sentence { color: var(--chumbo); }
.help .count { font-family: var(--font-mono); font-size: 0.625rem; color: var(--cinza); margin-left: 4px; }
/* a dica da correção e as dicas pedidas: a caixa de dica do mock (papel, borda névoa, rótulo em cima) */
.tip {
  margin-top: 10px; padding: 12px 14px; border: 1px solid var(--nevoa); border-radius: 12px;
  background: var(--papel); font-size: 0.8438rem; line-height: 1.55; color: var(--chumbo);
}
.tip .lbl { display: block; margin-bottom: 5px; }
/* as dicas pedidas, logo embaixo da resposta, na ordem em que vieram */
.hints { display: grid; gap: 8px; margin-top: 10px; }
.hints .tip { margin-top: 0; }
.hint-comeco span:last-child, .hint-palavra span:last-child { color: var(--tinta); font-weight: 500; }

.prov {
  margin-top: auto; padding-top: 22px; font-family: var(--font-mono); font-size: 0.6562rem;
  color: var(--cinza); border-top: 1px solid var(--nevoa);
}
/* em quanto tempo o card volta, dentro do botão da resposta */
.rev-acts { display: flex; flex-wrap: wrap; gap: 9px; margin-top: 16px; }
.rev-acts:not(.left) > * { flex: 1 1 9rem; }
/* o botão da resposta em duas linhas: a resposta em cima; embaixo, quando volta e a tecla */
.rev-acts .ans {
  flex-direction: column; align-items: stretch; gap: 6px; padding: 12px 14px; text-align: left;
}
.ans-main { display: flex; align-items: center; gap: 6px; font-size: 0.9375rem; font-weight: 500; }
.ans-meta {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-family: var(--font-mono); font-size: 0.6875rem; font-weight: 400; opacity: .75;
}
.ans-meta .kbd { margin-left: 0; }
/* o botão sugerido pela correção: um anel em volta, além do fundo cheio */
.rev-acts .suggested { box-shadow: 0 0 0 3px var(--papel), 0 0 0 5px var(--tinta); }
.suggest { margin-top: 18px; font-size: 0.8125rem; color: var(--fumaca); }
.suggest b { color: var(--tinta); font-weight: 600; }
.kbd {
  font-family: var(--font-mono); font-size: 0.625rem; border: 1px solid var(--nevoa); border-bottom-width: 2px;
  border-radius: 5px; padding: 2px 5px; color: var(--fumaca); background: var(--papel); margin-left: 6px;
}
.rev-done { text-align: center; padding: 56px 20px; }
.rev-done h2 { margin: 12px 0 10px; }
.rev-done .mute + .mute { margin-top: 14px; }
.rev-done .again { margin-top: 24px; }
</style>
