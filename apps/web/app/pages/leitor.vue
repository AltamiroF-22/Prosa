<script setup lang="ts">
import { FetchError } from 'ofetch'
import {
  getLanguageAdapter,
  isLanguageCode,
  TIPS,
  TRANSLATION_ERROR_CODES,
  type Tip,
  type MarkView,
  type TranslationScope,
  type TextSentence,
  type TextView,
  type TranslationUnavailable,
  type UnmarkResult,
} from '@prosa/shared'
import { spreadForProgress, spreadPages, spreadProgress } from '~/utils/bookPages'
import type { ReaderBubbleState } from '~/utils/readerBubble'

useHead({ title: 'Leitor — Prosa' })
// o livro ocupa a altura da janela, sem rolar
definePageMeta({ fullHeight: true })

const route = useRoute()
const preferences = usePreferencesStore()
const reading = useReadingApi()
const readAloud = useReadAloud()
const toast = useToast()
const { settings } = useReaderSettings()
const shadowing = useShadowing({
  onNotice: (message) => toast.add({ title: message, color: 'neutral' }),
})

const LAST_TEXT_KEY = 'prosa.leitor.ultimo'
/** Por quanto tempo o "Desfazer" fica na tela depois de marcar. */
const UNDO_MS = 6000
/** De quanto em quanto tempo o painel pergunta se a análise do sentido terminou. */
const POLL_MS = 2000
const POLL_MAX = 45
/** Altura mínima do livro, em px: numa janela mais baixa, a página rola. */
const MIN_BOOK_HEIGHT = 360

const view = ref<TextView | null>(null)
const loading = ref(false)
const error = ref('')
/** Marcas feitas (ou abertas) desde que o texto foi aberto, da mais nova para a mais antiga. */
const sessionMarks = ref<MarkView[]>([])
const marking = ref(false)

const adapter = computed(() =>
  getLanguageAdapter(view.value?.text.language ?? preferences.language)
)

/* ---------- o pinyin sobre o texto (VUL-46) ---------- */
const readingOverText = useReadingOverText(() => view.value?.text.language ?? preferences.language)
const wordColors = useWordColors(() => view.value?.text.language ?? preferences.language)
/** O "Mostrar pinyin": o pinyin de tudo, enquanto se segura o botão (ou até desligar). */
const showAllReadings = ref(false)
/** Segurar o botão por mais que isto mostra só enquanto segura; menos, liga e desliga. */
const HOLD_MS = 350
let hold: { at: number; wasOn: boolean } | null = null

function onShowReadingsDown(event: PointerEvent) {
  if (event.button !== 0) return
  hold = { at: performance.now(), wasOn: showAllReadings.value }
  showAllReadings.value = true
  window.addEventListener('pointerup', onShowReadingsUp, { once: true })
  window.addEventListener('pointercancel', onShowReadingsUp, { once: true })
}

function onShowReadingsUp() {
  if (!hold) return
  const held = performance.now() - hold.at >= HOLD_MS
  showAllReadings.value = held ? hold.wasOn : !hold.wasOn
  hold = null
}

/** Pelo teclado (Enter, espaço), o botão liga e desliga. */
function onShowReadingsClick(event: MouseEvent) {
  if (event.detail === 0) showAllReadings.value = !showAllReadings.value
}

/**
 * Tocar numa palavra com caractere sabido mostra o pinyin dele: é um sinal
 * de dúvida, e o servidor o mostra por alguns dias. Não conta como ajuda.
 */
function onDoubt(characters: { character: string; reading: string }[]) {
  if (!view.value) return
  // sem rede, o pinyin aparece do mesmo jeito; só a dúvida não fica guardada
  reading.doubtReadings(view.value.text.language, characters).catch(() => {})
}

/** O texto aberto. Sem ele, a tela é a estante: a pessoa escolhe o que ler (VUL-24). */
const textId = computed(() => {
  const raw = Number(route.query.texto)
  return Number.isInteger(raw) && raw > 0 ? raw : null
})

/** O último texto lido neste navegador: o "Continuar lendo" da estante. */
const lastTextId = ref<number | null>(null)
function readLastTextId() {
  const last = Number(readStored(LAST_TEXT_KEY))
  lastTextId.value = Number.isInteger(last) && last > 0 ? last : null
}

async function load(id: number, { keepSession = false } = {}) {
  loading.value = !view.value
  error.value = ''
  try {
    const loaded = await reading.getText(id)
    view.value = loaded
    writeStored(LAST_TEXT_KEY, String(id))
    if (!keepSession) sessionMarks.value = []
    // o idioma ativo acompanha o texto aberto
    if (isLanguageCode(loaded.text.language) && loaded.text.language !== preferences.language) {
      preferences.setLanguage(loaded.text.language)
    }
  } catch (cause) {
    view.value = null
    error.value = apiErrorMessage(cause, { 404: 'Esse texto não foi encontrado.' })
    writeStored(LAST_TEXT_KEY, null)
  } finally {
    loading.value = false
  }
}

watch(
  textId,
  (id) => {
    if (id) return load(id)
    // de volta à estante: o texto fecha (o watch de `view` para o áudio)
    view.value = null
    error.value = ''
    readLastTextId()
  },
  { immediate: true }
)

/* ---------- a gaveta "Marcadas nesta sessão": só aberta quando se quer ---------- */
/**
 * As marcas ficam numa gaveta lateral, fechada enquanto se lê. Ela abre
 * pelo botão "Marcadas", pelo "Abrir o painel" do menu e pelo "Ver" do aviso
 * de marcar. Fechada, continua montada (e fora do Tab): o que se revelou
 * num card não se perde.
 */
const drawerOpen = ref(false)
const drawer = ref<HTMLElement | null>(null)
const DRAWER_TOGGLE_ID = 'leitor-marcadas'

function openDrawer() {
  drawerOpen.value = true
  void nextTick(() => drawer.value?.querySelector<HTMLElement>('.drawer-close')?.focus())
}

function closeDrawer() {
  const inside = drawer.value?.contains(document.activeElement)
  drawerOpen.value = false
  if (inside) document.getElementById(DRAWER_TOGGLE_ID)?.focus()
}

function toggleDrawer() {
  if (drawerOpen.value) closeDrawer()
  else openDrawer()
}

/* ---------- marcar, abrir, desmarcar ---------- */
function reload() {
  // recarrega para as cores (e as junções do dicionário) ficarem em dia
  if (view.value) return load(view.value.text.id, { keepSession: true })
}

/** Põe a marca no topo do painel (ou atualiza, se já está lá). */
function show(mark: MarkView) {
  sessionMarks.value = [
    mark,
    ...sessionMarks.value.filter((item) => item.occurrence.id !== mark.occurrence.id),
  ]
}

/** Título do aviso depois de marcar: para estudar ou como "já sei". */
function markedTitle(mark: MarkView, known: boolean) {
  const phrase = mark.lexeme.kind === 'phrase'
  if (!known) return phrase ? 'Trecho marcado.' : 'Palavra marcada.'
  return mark.sense
    ? 'Já sei: este sentido saiu da fila.'
    : 'Já sei: o sentido daqui fica sabido assim que for definido.'
}

/**
 * Marcar para estudar ou, com `known`, "já sei (neste sentido)": a marca
 * passa pela análise do sentido (ou a pessoa escolhe), e o sentido daqui é
 * o que fica sabido.
 */
async function onMark(range: { start: number; end: number }, { known = false } = {}) {
  if (!view.value || marking.value) return
  marking.value = true
  try {
    const mark = await reading.mark(view.value.text.id, range.start, range.end, { known })
    show(mark)
    // marcou para estudar: as dicas de tocar e de marcar já não servem
    if (!known) {
      void tips.dismiss('tocar_palavra', 'marcar')
      markedNow.value = true
    }
    await reload()
    // marcar é instantâneo; dá para voltar atrás por alguns segundos, e ver na gaveta
    toast.add({
      title: markedTitle(mark, known),
      duration: UNDO_MS,
      actions: [
        { label: 'Desfazer', size: 'xs', variant: 'outline', onClick: () => undo(mark.occurrence.id) },
        { label: 'Ver', size: 'xs', variant: 'ghost', onClick: () => openDrawer() },
      ],
    })
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  } finally {
    marking.value = false
  }
}

async function undo(occurrenceId: number) {
  try {
    await reading.unmark(occurrenceId)
    sessionMarks.value = sessionMarks.value.filter((item) => item.occurrence.id !== occurrenceId)
    await reload()
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  }
}

function onKnow(range: { start: number; end: number }) {
  return onMark(range, { known: true })
}

/** "Já sei" ou "voltar a estudar" numa marca (pelo menu): vale para o sentido dela. */
async function onKnown(markId: number, known: boolean) {
  try {
    const mark = await reading.setKnown(markId, known)
    show(mark)
    await reload()
    toast.add({ title: known ? markedTitle(mark, true) : 'De volta à fila: este sentido volta a ser estudado.' })
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  }
}

/** "Abrir o painel" numa marca do texto: a gaveta abre com ela no topo. */
async function onOpen(markId: number) {
  try {
    show(await reading.getMark(markId))
    openDrawer()
  } catch (cause) {
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  }
}

function onUpdated(mark: MarkView) {
  show(mark)
  void reload()
}

function onReplaced(old: number, mark: MarkView) {
  sessionMarks.value = sessionMarks.value.filter((item) => item.occurrence.id !== old)
  show(mark)
  void reload()
}

const UNMARK_MESSAGES: Record<UnmarkResult['card'], string> = {
  deleted: 'Desmarcada.',
  kept: 'Desmarcada. O card continua, pelas outras frases onde apareceu.',
  archived: 'Desmarcada. O card tinha revisões: foi arquivado, com o histórico.',
}

function onRemoved(occurrenceId: number, result: UnmarkResult) {
  sessionMarks.value = sessionMarks.value.filter((item) => item.occurrence.id !== occurrenceId)
  toast.add({ title: UNMARK_MESSAGES[result.card] })
  void reload()
}

/* ---------- o balão junto da palavra: definição e traduções (menu), só sob pedido ---------- */
const bubble = shallowRef<ReaderBubbleState | null>(null)
let bubbleId = 0

/** O motivo que o servidor deu (sem IA, no limite…) ou a mensagem de sempre. */
function translationError(cause: unknown) {
  const data = cause instanceof FetchError ? (cause.data as TranslationUnavailable | undefined) : undefined
  if (data && (TRANSLATION_ERROR_CODES as readonly string[]).includes(data.code)) return data.message
  return apiErrorMessage(cause)
}

/**
 * Em português, num balão junto da palavra:
 * - a palavra (ou o trecho) no sentido da frase, para a leitura rápida (a
 *   frase vai para a IA só como contexto);
 * - ou a frase inteira em que ela aparece.
 *
 * O que já foi traduzido volta do servidor sem gastar. Sem IA, avisa e nada
 * trava. Não conta como ajuda nos cards.
 */
async function onTranslate(request: {
  start: number
  end: number
  scope: TranslationScope
  phrase: boolean
}) {
  if (!view.value) return
  const id = ++bubbleId
  const textId = view.value.text.id
  const { start, end } = request
  const current = () => bubble.value?.id === id
  try {
    if (request.scope === 'palavra') {
      const title = request.phrase ? 'Tradução do trecho' : 'Tradução da palavra'
      bubble.value = { id, start, end, kind: 'traducao', scope: 'palavra', title, view: null }
      const result = await reading.translateWord(textId, start, end)
      if (current()) bubble.value = { id, start, end, kind: 'traducao', scope: 'palavra', title, view: result }
    } else {
      const title = 'Tradução da frase'
      bubble.value = { id, start, end, kind: 'traducao', scope: 'frase', title, view: null }
      const result = await reading.translateSentence(textId, start, end)
      if (current()) bubble.value = { id, start, end, kind: 'traducao', scope: 'frase', title, view: result }
    }
  } catch (cause) {
    if (!current()) return
    bubble.value = null
    toast.add({ title: translationError(cause), color: 'neutral' })
  }
}

/**
 * As definições do dicionário, com a classe gramatical, no balão. Não cria
 * card nem ocorrência, não chama a IA e não conta como ajuda; dali dá para
 * marcar para estudar.
 */
async function onDefine(range: { start: number; end: number }) {
  if (!view.value) return
  const id = ++bubbleId
  bubble.value = { id, ...range, kind: 'definicao', view: null }
  try {
    const result = await reading.definition(view.value.text.id, range.start, range.end)
    if (bubble.value?.id === id) bubble.value = { id, ...range, kind: 'definicao', view: result }
  } catch (cause) {
    if (bubble.value?.id !== id) return
    bubble.value = null
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  }
}

/* ---------- o toque na palavra (VUL-47): ouve e mostra a leitura e o significado ---------- */
const scaffolds = useScaffolds(() => view.value?.text.language ?? preferences.language)
/** O andaime `significado_ao_tocar`: sem ele, o clique só ouve (VUL-10). */
const tapMeaning = computed(() => scaffolds.isOn('significado_ao_tocar'))

/* ---------- os primeiros passos (VUL-51) ---------- */
/**
 * Dicas curtas por cima do livro, uma de cada vez, uma vez só por pessoa (o
 * servidor guarda): tocar numa palavra, marcar e, depois da primeira marca,
 * para onde ela vai. Fazer o que a dica diz também a dá por vista.
 */
const tips = useTipsStore()
void tips.load()
/** Marcou para estudar nesta abertura: a hora da dica da primeira marca. */
const markedNow = ref(false)

const TIP_TEXTS = computed<Record<Tip, string>>(() => ({
  tocar_palavra: tapMeaning.value
    ? 'Toque numa palavra para ouvir e ver o significado.'
    : 'Toque numa palavra para ouvir.',
  marcar:
    'Para estudar uma palavra, segure o dedo nela ou clique com o botão direito e escolha “Marcar para estudar”. Arraste para marcar um trecho.',
  primeira_marca:
    'Pronto: a frase desta palavra vai virar exercício na Revisão. Marque o que quiser estudar e revise todo dia.',
}))

const currentTip = computed<Tip | null>(() => {
  if (!tips.ready || shadowing.active.value) return null
  if (markedNow.value && !tips.isSeen('primeira_marca')) return 'primeira_marca'
  return (['tocar_palavra', 'marcar'] as const).find((tip) => !tips.isSeen(tip)) ?? null
})

function skipTips() {
  void tips.dismiss(...TIPS)
}

/**
 * O balão do toque: a leitura e o significado curto em português do
 * sentido mais comum, com marcar, traduzir a frase e "Mais" (o menu). Só
 * lê: não cria lexema, card nem ocorrência e não conta como ajuda.
 */
async function onGlance(range: { start: number; end: number }) {
  if (!view.value) return
  const id = ++bubbleId
  bubble.value = { id, ...range, kind: 'toque', view: null }
  try {
    const result = await reading.definition(view.value.text.id, range.start, range.end, {
      glance: true,
    })
    if (bubble.value?.id === id) bubble.value = { id, ...range, kind: 'toque', view: result }
  } catch (cause) {
    if (bubble.value?.id !== id) return
    bubble.value = null
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  }
}

function closeBubble() {
  bubbleId++
  bubble.value = null
}

/* ---------- a leitura "com apoio" (VUL-48): a tradução embaixo de cada frase ---------- */
const sentenceTranslation = useSentenceTranslation(
  () => view.value?.text.language ?? preferences.language
)
/** As frases do texto aberto e a tradução de cada uma (null: o modo está desligado). */
const sentences = ref<TextSentence[] | null>(null)
/** A IA não está disponível (sem chave, no limite): o modo avisou e ficou só com o que já havia. */
const translationBlocked = ref(false)
/** As frases (pelo início) já pedidas ao servidor: cada uma vai uma vez por abertura. */
const askedSentences = new Set<number>()
/** O trecho da dupla aberta e da seguinte, que o livro avisa. */
let visibleRange: { start: number; end: number } | null = null
/** As frases de qual abertura estão sendo traduzidas agora (0: nenhuma). */
let translatingFor = 0
let sentencesFor = 0

/** As frases que o livro mostra: sem IA, só as que já têm tradução (o resto fica como hoje). */
const shownSentences = computed(() => {
  const list = sentences.value
  if (!list) return null
  return translationBlocked.value ? list.filter((sentence) => sentence.translation !== null) : list
})

watch(
  [() => view.value?.text.id, sentenceTranslation.on],
  async ([id, on]) => {
    const current = ++sentencesFor
    sentences.value = null
    translationBlocked.value = false
    askedSentences.clear()
    if (!id || !on) return
    try {
      const result = await reading.sentenceTranslations(id)
      if (current !== sentencesFor) return
      sentences.value = result.sentences
      void translateVisible()
    } catch (cause) {
      if (current === sentencesFor) toast.add({ title: apiErrorMessage(cause), color: 'error' })
    }
  },
  { immediate: true }
)

function onVisible(range: { start: number; end: number }) {
  visibleRange = range
  void translateVisible()
}

/**
 * Traduz as frases da dupla aberta e da seguinte que ainda não têm
 * tradução (não o texto inteiro), numa chamada só. O que já foi traduzido
 * volta do servidor sem gastar. Sem IA, avisa uma vez e o leitor segue
 * como sempre. Não conta como ajuda nos cards.
 */
async function translateVisible() {
  const list = sentences.value
  const range = visibleRange
  const id = view.value?.text.id
  if (!list || !range || !id || translatingFor === sentencesFor || translationBlocked.value) return
  const missing = list.filter(
    (sentence) =>
      sentence.translation === null &&
      !askedSentences.has(sentence.start) &&
      sentence.end > range.start &&
      sentence.start < range.end
  )
  if (missing.length === 0) return
  for (const sentence of missing) askedSentences.add(sentence.start)

  const current = sentencesFor
  translatingFor = current
  let again = false
  try {
    const result = await reading.translateSentences(id, missing[0]!.start, missing.at(-1)!.end)
    if (current !== sentencesFor || !sentences.value) return
    const fresh = new Map(result.sentences.map((sentence) => [sentence.start, sentence.translation]))
    sentences.value = sentences.value.map((sentence) => {
      const translation = fresh.get(sentence.start)
      return translation ? { ...sentence, translation } : sentence
    })
    // ficaram frases para o próximo pedido (o limite de uma chamada)
    if (result.more) {
      for (const sentence of result.sentences) {
        if (sentence.translation === null) askedSentences.delete(sentence.start)
      }
      again = true
    }
  } catch (cause) {
    if (current !== sentencesFor) return
    const unavailable =
      cause instanceof FetchError &&
      (TRANSLATION_ERROR_CODES as readonly string[]).includes(
        (cause.data as TranslationUnavailable | undefined)?.code ?? ''
      )
    if (unavailable) {
      translationBlocked.value = true
      toast.add({
        title: `A tradução das frases não está disponível: ${translationError(cause)}`,
        color: 'neutral',
      })
    } else {
      // sem rede: tenta de novo na próxima virada de página
      for (const sentence of missing) askedSentences.delete(sentence.start)
      toast.add({ title: apiErrorMessage(cause), color: 'error' })
    }
  } finally {
    if (translatingFor === current) translatingFor = 0
  }
  if (again) void translateVisible()
}

/* ---------- a análise do sentido, que chega depois ---------- */
const polls = new Map<number, number>()
let pollTimer: ReturnType<typeof setInterval> | undefined

async function poll() {
  const pending = sessionMarks.value.filter((mark) => mark.occurrence.status === 'analisando')
  if (pending.length === 0) return
  let changed = false
  for (const mark of pending) {
    const id = mark.occurrence.id
    const tries = (polls.get(id) ?? 0) + 1
    polls.set(id, tries)
    if (tries > POLL_MAX) continue
    try {
      const fresh = await reading.getMark(id)
      if (fresh.occurrence.status !== 'analisando') {
        sessionMarks.value = sessionMarks.value.map((item) =>
          item.occurrence.id === id ? fresh : item
        )
        changed = true
      }
    } catch {
      // sem rede ou a marca saiu: tenta na próxima volta
    }
  }
  if (changed) await reload()
}

onMounted(() => {
  pollTimer = setInterval(() => void poll(), POLL_MS)
})
onBeforeUnmount(() => clearInterval(pollTimer))

/** O botão do "Ouvir tudo": começa, pausa e continua. */
async function listenAll() {
  if (readAloud.status.value === 'tocando') return readAloud.pause()
  if (readAloud.status.value === 'pausado') return readAloud.resume()
  if (!view.value) return
  wordAudio.stop()
  shadowing.stop()
  // parágrafo a parágrafo, como o servidor corta, com a palavra falada destacada
  const { id, body } = view.value.text
  const result = await readAloud.start(id, body, adapter.value)
  const message = readAloud.notice(adapter.value, result)
  if (message) toast.add({ title: message, color: 'neutral' })
}

const LISTEN_LABELS = { parado: 'Ouvir tudo', tocando: 'Pausar', pausado: 'Continuar' } as const

/* ---------- clique numa palavra: ouve a palavra ---------- */
const wordAudio = useAudio()
/** A palavra que está tocando, para o destaque no texto. */
const hearing = shallowRef<{ start: number; end: number } | null>(null)

/**
 * Ouve a palavra sozinha (nunca recortada do áudio da frase), na voz de
 * Configurações e pelo cache do servidor. Não cria nada e não conta como
 * ajuda. Clicar de novo recomeça; outra palavra para a anterior; o "Ouvir
 * tudo" pausa, e continua de onde estava. Com o andaime
 * `significado_ao_tocar` (VUL-47), abre também o balão com a leitura e o
 * significado (fora do shadowing, em que o clique só ouve).
 */
async function onListen(word: { start: number; end: number; text: string }) {
  // no meio de um passo do shadowing, a palavra esperaria a vez
  if (shadowing.active.value && shadowing.phase.value !== 'escolha') return
  if (readAloud.status.value === 'tocando') readAloud.pause()
  const range = { start: word.start, end: word.end }
  if (currentTip.value === 'tocar_palavra') void tips.dismiss('tocar_palavra')
  if (tapMeaning.value && !shadowing.active.value) void onGlance(range)
  hearing.value = range
  const result = await wordAudio.playWord(word.text, adapter.value, {
    onEnd: () => {
      if (hearing.value === range) hearing.value = null
    },
  })
  const message = wordAudio.notice(adapter.value, result)
  if (message) toast.add({ title: message, color: 'neutral' })
}

/* ---------- shadowing: frase por frase, sem sair do leitor ---------- */
/** Começa (ou pula para) a frase em `at`, ou a primeira. */
async function startShadowing(at?: number) {
  if (!view.value) return
  readAloud.stop()
  wordAudio.stop()
  hearing.value = null
  const { id, body } = view.value.text
  const message = await shadowing.open(id, body, adapter.value, at)
  if (message) toast.add({ title: message, color: 'error' })
}

function onShadow(range: { start: number; end: number }) {
  void startShadowing(range.start)
}

/* ---------- o livro: páginas, altura e virar a página ---------- */
const doc = ref<HTMLElement | null>(null)
/** A dupla de páginas visível (a partir de 0). */
const page = ref(0)
const book = reactive({ spreads: 1, columns: 1, perSpread: 1 })
/** A altura do livro: o que sobra da janela abaixo do título. */
const docHeight = ref<number | null>(null)
/** O texto em que a página já voltou para onde se parou de ler. */
let restoredFor: number | null = null

function fitBook() {
  const element = doc.value
  if (!element) return
  const main = element.closest('main')
  const bottom = main ? Number.parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0
  const top = element.getBoundingClientRect().top + window.scrollY
  docHeight.value = Math.max(MIN_BOOK_HEIGHT, Math.floor(window.innerHeight - top - bottom))
}

/** As páginas mudaram: a primeira vez em cada texto, volta para onde se parou. */
function onLayout(layout: { spreads: number; columns: number; perSpread: number }) {
  Object.assign(book, layout)
  const current = view.value
  if (current && restoredFor !== current.text.id) {
    restoredFor = current.text.id
    page.value = spreadForProgress(current.text.progress, layout.spreads)
  }
  // um texto que cabe numa dupla já está lido ao abrir (nada muda para o watch ver)
  updateProgress()
}

function turn(step: number) {
  page.value = Math.min(book.spreads - 1, Math.max(0, page.value + step))
}

const pageLabel = computed(() => {
  const { first, last } = spreadPages(page.value, book.columns, book.perSpread)
  return first === last
    ? `página ${first} de ${book.columns}`
    : `páginas ${first}–${last} de ${book.columns}`
})

/**
 * ← → (fora das palavras, onde as setas andam de palavra em palavra) e
 * PageUp/PageDown viram a página. Nada acontece num campo, num menu, num
 * balão ou na gaveta.
 */
function onPageKey(event: KeyboardEvent) {
  if (!view.value || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
  const target = event.target as HTMLElement | null
  if (target?.closest?.('input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"], .drawer')) return
  // P: o "Mostrar pinyin" liga e desliga
  if ((event.key === 'p' || event.key === 'P') && !event.repeat && readingOverText.available.value) {
    event.preventDefault()
    showAllReadings.value = !showAllReadings.value
    return
  }
  const step =
    event.key === 'PageDown' || event.key === 'ArrowRight'
      ? 1
      : event.key === 'PageUp' || event.key === 'ArrowLeft'
        ? -1
        : 0
  if (step === 0) return
  event.preventDefault()
  turn(step)
}

/* ---------- progresso de leitura: até a dupla mais adiante que se viu ---------- */
const progress = ref(0)
let saved = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined

function updateProgress() {
  if (!view.value || restoredFor !== view.value.text.id) return
  const value = spreadProgress(page.value, book.spreads)
  if (value > progress.value) progress.value = value
}

watch([page, () => book.spreads], updateProgress)

watch(progress, (value) => {
  if (!view.value || value <= saved) return
  clearTimeout(saveTimer)
  const id = view.value.text.id
  saveTimer = setTimeout(async () => {
    try {
      await reading.saveProgress(id, value)
      saved = value
    } catch {
      // sem rede: tenta de novo na próxima virada de página
    }
  }, 800)
})

watch(view, (current, previous) => {
  // outro texto: a leitura do anterior para
  if (current?.text.id !== previous?.text.id) {
    readAloud.stop()
    wordAudio.stop()
    shadowing.close()
    closeBubble()
    drawerOpen.value = false
    showAllReadings.value = false
    // reabrir o mesmo texto depois da estante volta para onde se parou
    restoredFor = null
  }
  if (current && current.text.id !== previous?.text.id) {
    progress.value = current.text.progress
    saved = current.text.progress
    page.value = 0
    void nextTick(fitBook)
  }
})

onMounted(() => {
  window.addEventListener('resize', fitBook, { passive: true })
  window.addEventListener('keydown', onPageKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', fitBook)
  window.removeEventListener('keydown', onPageKey)
  readAloud.stop()
  wordAudio.stop()
})

</script>

<template>
  <ReaderShelf v-if="!textId" :last-text-id="lastTextId" />
  <section v-else>
    <h1 class="sr-only" :lang="view ? adapter.locale : undefined">
      {{ view?.text.title ?? 'Lendo' }}
    </h1>

    <p v-if="error" role="alert" class="text-sm text-error">
      {{ error }}
      <NuxtLink to="/leitor" class="text-tinta underline underline-offset-4">Voltar à estante</NuxtLink>
    </p>
    <p v-else-if="loading" class="text-fumaca">
      Abrindo o texto…
    </p>

    <div v-else-if="view" ref="doc" class="reader-doc" :style="docHeight ? { height: `${docHeight}px` } : undefined">
      <div class="tools">
        <div class="tools-main">
          <ReaderShadowing v-if="shadowing.active.value" :shadowing="shadowing" />
          <template v-else>
            <UButton size="sm" variant="outline" @click="listenAll">
              {{ LISTEN_LABELS[readAloud.status.value] }}
            </UButton>
            <UButton
              v-if="readAloud.status.value !== 'parado'"
              size="sm"
              variant="ghost"
              @click="readAloud.stop()"
            >
              Parar
            </UButton>
            <UButton size="sm" variant="outline" @click="startShadowing()">
              Shadowing
            </UButton>
            <UButton
              v-if="readingOverText.available.value"
              size="sm"
              :variant="showAllReadings ? 'solid' : 'ghost'"
              color="neutral"
              :aria-pressed="showAllReadings"
              :title="`Segure para ver o ${readingOverText.name.value} de tudo; clique (ou P) liga e desliga`"
              data-testid="show-readings"
              @pointerdown="onShowReadingsDown"
              @click="onShowReadingsClick"
            >
              Mostrar {{ readingOverText.name.value }}
            </UButton>
          </template>
        </div>
        <div class="tools-side">
          <NuxtLink to="/leitor" class="lbl back">← Estante</NuxtLink>
          <UPopover :content="{ side: 'bottom', align: 'end' }">
            <UButton size="sm" variant="outline" color="neutral" aria-label="Ajustes de leitura" title="Ajustes de leitura">
              Aa
            </UButton>
            <template #content>
              <ReaderSettings :language="view.text.language" />
            </template>
          </UPopover>
          <UButton
            :id="DRAWER_TOGGLE_ID"
            size="sm"
            :variant="drawerOpen ? 'solid' : 'outline'"
            color="neutral"
            :aria-expanded="drawerOpen"
            aria-controls="leitor-gaveta"
            @click="toggleDrawer"
          >
            Marcadas
            <span class="chip">{{ sessionMarks.length }}</span>
          </UButton>
        </div>
      </div>

      <ReaderProse
        v-model:page="page"
        class="book-area"
        :tokens="view.tokens"
        :marks="view.marks"
        :locale="adapter.locale"
        :settings="settings"
        :spoken="shadowing.active.value ? shadowing.spoken.value : readAloud.spoken.value"
        :hearing="hearing"
        :focus="shadowing.sentence.value"
        :bubble="bubble"
        :reading-mode="readingOverText.mode.value"
        :show-all-readings="showAllReadings"
        :word-colors="wordColors.on.value"
        :tap-meaning="tapMeaning"
        :sentences="shownSentences"
        :translations-shown="sentenceTranslation.always.value"
        @listen="onListen"
        @doubt="onDoubt"
        @mark="onMark"
        @know="onKnow"
        @known="onKnown"
        @open="onOpen"
        @translate="onTranslate"
        @shadow="onShadow"
        @define="onDefine"
        @close-bubble="closeBubble"
        @layout="onLayout"
        @visible="onVisible"
      />

      <ReaderTip
        v-if="currentTip"
        :key="currentTip"
        :text="TIP_TEXTS[currentTip]"
        :link="currentTip === 'primeira_marca' ? { label: 'Ver a Revisão', to: '/revisao' } : undefined"
        @ok="tips.dismiss(currentTip)"
        @skip="skipTips"
      />

      <nav class="pager" aria-label="Páginas">
        <UButton
          size="sm"
          variant="ghost"
          color="neutral"
          icon="i-lucide-chevron-left"
          aria-label="Página anterior"
          :disabled="page <= 0"
          @click="turn(-1)"
        />
        <span class="lbl" aria-live="polite">{{ pageLabel }}</span>
        <UButton
          size="sm"
          variant="ghost"
          color="neutral"
          icon="i-lucide-chevron-right"
          aria-label="Próxima página"
          :disabled="page >= book.spreads - 1"
          @click="turn(1)"
        />
      </nav>
    </div>

    <aside
      id="leitor-gaveta"
      ref="drawer"
      class="drawer"
      :class="{ open: drawerOpen }"
      :inert="!drawerOpen"
      aria-label="Marcadas nesta sessão"
      @keydown.esc="closeDrawer"
    >
      <div class="panel-top">
        <span class="lbl">Marcadas nesta sessão</span>
        <span class="chip">{{ sessionMarks.length }}</span>
        <UButton
          class="drawer-close ms-auto"
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-x"
          aria-label="Fechar a gaveta"
          @click="closeDrawer"
        />
      </div>
      <div class="drawer-body">
        <div v-if="sessionMarks.length === 0" class="empty">
          Nada marcado ainda.<br>Clique direito numa palavra (ou segure o dedo) e escolha “Marcar para estudar” — ou arraste sobre várias para pegar um trecho.
        </div>
        <MarkPanelItem
          v-for="mark in sessionMarks"
          :key="mark.occurrence.id"
          :mark="mark"
          :adapter="adapter"
          @updated="onUpdated"
          @replaced="onReplaced"
          @removed="onRemoved"
        />

        <div class="reader-hint">
          Clique (ou Enter) = ouve a palavra<template v-if="tapMeaning"> e mostra a leitura e o significado</template><template v-if="readingOverText.available.value"> (e mostra o {{ readingOverText.name.value }} escondido; P ou “Mostrar {{ readingOverText.name.value }}” mostra o de tudo)</template> <template v-if="shownSentences"> · “ver tradução” (ou T na palavra) = a tradução da frase</template> · clique direito, segurar o dedo ou tecla de menu = ações da palavra (inclusive o shadowing a partir dela) · arraste = seleciona o trecho · ← → ou PageUp/PageDown viram a página · Esc fecha
          <div class="legend">
            <span><i style="background: var(--mk-user)" />marcada por você</span>
            <span><i style="background: var(--mk-alvo)" />alvo do treino</span>
            <span><i style="background: var(--mk-trava)" />onde travou</span>
            <span><i style="background: var(--mk-sabida)" />já sei neste sentido</span>
            <span><i class="studied" />já estudou ou já sabe um sentido desta palavra</span>
            <span><i style="background: var(--mk-fala)" />sendo lida agora</span>
          </div>
        </div>
      </div>
    </aside>
  </section>
</template>

<style scoped>
/* Leitor do protótipo (.reader-doc, .legend), agora como livro aberto */
/* o livro: as ferramentas em cima, as páginas no meio, o virar embaixo */
.reader-doc {
  position: relative; display: flex; flex-direction: column;
  background: var(--papel-quente); border: 1px solid var(--nevoa); border-radius: 14px; padding: 22px 34px 10px;
}
/* a barra do livro: ouvir e shadowing à esquerda; estante, ajustes e marcadas à direita */
.tools { display: flex; align-items: flex-start; gap: 16px; margin-bottom: 18px; flex: 0 0 auto; }
.tools-main { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 12px; }
.tools-main > .shadowing { flex: 1 1 auto; min-width: 0; margin-bottom: 0; }
.tools-side { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; }
.tools-side .chip { margin-left: 4px; }
.back { text-decoration: none; margin-right: 4px; }
.back:hover { color: var(--tinta); }
.book-area { flex: 1 1 auto; min-height: 0; }
.pager { display: flex; align-items: center; justify-content: center; gap: 14px; padding-top: 8px; flex: 0 0 auto; }
.pager .lbl { min-width: 11em; text-align: center; }

/* a gaveta das marcas: desliza da direita, sem tapar o texto enquanto está fechada */
.drawer {
  position: fixed; top: 0; right: 0; bottom: 0; z-index: 40;
  width: min(420px, 100vw); display: flex; flex-direction: column;
  background: var(--papel); border-left: 1px solid var(--nevoa);
  box-shadow: -18px 0 40px -28px rgb(0 0 0 / .35);
  transform: translateX(100%); visibility: hidden;
  transition: transform .25s ease, visibility 0s linear .25s;
}
.drawer.open { transform: none; visibility: visible; transition: transform .25s ease; }
@media (prefers-reduced-motion: reduce) { .drawer, .drawer.open { transition: none; } }
.panel-top { display: flex; align-items: center; gap: 8px; padding: 18px 20px 12px; border-bottom: 1px solid var(--nevoa); }
.drawer-body { flex: 1 1 auto; overflow-y: auto; padding: 16px 20px 24px; }

.reader-hint { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--nevoa); font-size: 0.7812rem; color: var(--cinza); }
.legend { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 12px; font-size: 0.7188rem; color: var(--fumaca); }
.legend i {
  display: inline-block; width: 11px; height: 11px; border-radius: 3px; vertical-align: -1px;
  margin-right: 5px; border: 1px solid var(--nevoa);
}
.legend i.studied { border: 0; border-bottom: 1px solid var(--cinza); border-radius: 0; height: 9px; }

@media (max-width: 1000px) {
  .reader-doc { padding: 16px 18px 8px; }
}
@media (max-width: 640px) {
  .tools { flex-direction: column-reverse; align-items: stretch; gap: 10px; }
  .tools-side { justify-content: flex-end; }
}
</style>
