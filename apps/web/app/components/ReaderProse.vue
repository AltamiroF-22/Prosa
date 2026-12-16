<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import {
  readingOverText,
  readingVisible,
  type AnalyzedToken,
  type CharReading,
  type ReadingOverTextMode,
  type TextMark,
  type TextSentence,
  type TranslationScope,
} from '@prosa/shared'
import { READER_DEFAULTS, READER_LINE_HEIGHTS, type ReaderSettings } from '~/composables/useReaderSettings'
import { bookLayout, spreadAdvance, spreadOf, type BookGeometry } from '~/utils/bookPages'
import type { ReaderBubbleState } from '~/utils/readerBubble'

/**
 * O texto no leitor, do jeito que foi colado (quebras de linha e espaços
 * preservados), como um livro aberto: duas páginas lado a lado (uma na tela
 * estreita, ou como a pessoa escolher), sem rolar. O texto corre em colunas
 * de altura fixa, e virar a página (`page`, a dupla visível) desloca as
 * colunas para o lado; as contas ficam em `utils/bookPages.ts`. Mudar a
 * letra, a entrelinha ou a largura recalcula as páginas e mantém na tela a
 * primeira palavra que se estava lendo.
 *
 * Clique (ou toque) numa palavra = ouve a palavra, e só: não marca nem abre
 * painel, inclusive numa palavra marcada. Funciona com mouse e com toque.
 *
 * O menu de ações (VUL-11) abre:
 * - pelo clique direito numa palavra;
 * - por segurar o dedo na palavra (LONG_PRESS_MS), cancelado se o dedo se
 *   mexer;
 * - pela tecla de menu (ou Shift+F10) na palavra com foco;
 * - ao soltar um arrastar sobre várias palavras: arrastar seleciona o
 *   trecho, e o menu decide o que fazer com ele.
 *
 * O menu abre junto da palavra (ou do trecho), sem cobri-la, e só mostra o
 * que cabe: "Abrir o painel" numa palavra marcada, "Marcar para estudar" no
 * resto; "Já sei (neste sentido)", ou "Voltar a estudar" numa marca sabida
 * (VUL-14); e sempre "Ver a definição" (VUL-19), "Traduzir a palavra" (ou
 * "o trecho": no sentido da frase) e "Traduzir a frase" (VUL-22). A
 * definição e as traduções aparecem num balão junto da palavra
 * (`ReaderBubble`), sem sair do texto. Esc ou clicar fora fecha sem fazer
 * nada; Esc também cancela um arrastar no meio.
 *
 * Pelo teclado, o texto é uma parada só do Tab: as setas andam pelas
 * palavras (virando a página quando a próxima está na outra) e Enter (ou
 * espaço) ouve a palavra.
 *
 * Com `tapMeaning` (VUL-47), o clique (ou o Enter) também abre o balão da
 * leitura e do significado (quem pede é o leitor, no `listen`); dele, "Mais"
 * abre o menu da palavra. Esc fecha o balão e devolve o foco à palavra.
 *
 * A palavra que está tocando (`hearing`) ganha o mesmo roxo pastel da
 * palavra falada.
 *
 * Cores pelo card do sentido marcado neste texto: marcada por você
 * (amarelo), alvo do treino (rosa), onde travou (pêssego) e já sei neste
 * sentido (azul, sem sublinhado). Não existe "dominada" por palavra:
 * palavra sem marca aqui, mas com card de algum sentido, ganha só um
 * sublinhado leve e neutro. Trechos marcados ganham a faixa de "marcada"
 * (ou a azul, se sabidos); marca esperando a análise do sentido pulsa de
 * leve. O verde pastel fica guardado para outro cenário.
 *
 * No shadowing (VUL-13), a frase em treino (`focus`) fica em destaque e o
 * resto do texto se apaga; o menu ganha "Shadowing desta frase", para
 * começar (ou pular) de qualquer frase.
 *
 * Durante o "Ouvir tudo", a palavra falada (`spoken`) ganha um fundo roxo
 * pastel, e o livro vira a página quando ela passa para a seguinte. Numa
 * palavra marcada, o roxo cobre a cor da marca só enquanto ela é falada; o
 * sublinhado da marca continua.
 *
 * No mandarim, o pinyin vai pequeno sobre cada caractere (VUL-46), pela
 * opção do "Aa" (`readingMode`): só no que a pessoa não sabe, sempre ou
 * nunca. `showAllReadings` é o "Mostrar pinyin" da barra. Tocar numa
 * palavra com caractere sabido mostra o pinyin dela e avisa a dúvida
 * (`doubt`): o servidor o mostra por alguns dias. O pinyin escondido ocupa
 * o mesmo lugar (só fica invisível), para a página não mudar quando um
 * caractere o perde ou ganha.
 *
 * Na leitura "com apoio" (VUL-48, `sentences`), cada frase ganha embaixo a
 * tradução em português, menor e apagada. Ela fica escondida (guardando o
 * lugar) até a pessoa tocar em "ver tradução", ou na palavra com T; com
 * `translationsShown`, fica sempre à mostra. Depois de cada frase, o texto
 * continua na linha seguinte (os espaços entre as frases saem; a quebra de
 * parágrafo fica). O livro avisa (`visible`) o trecho da dupla aberta e da
 * seguinte: é o que se traduz.
 */
const props = defineProps<{
  tokens: AnalyzedToken[]
  marks: TextMark[]
  locale: string
  /** Os ajustes do "Aa"; sem eles, os padrões. */
  settings?: ReaderSettings
  spoken?: { start: number; end: number } | null
  hearing?: { start: number; end: number } | null
  /** A frase do shadowing: o resto do texto se apaga. */
  focus?: { start: number; end: number } | null
  /** O balão junto da palavra: a definição ou a tradução pedida pelo menu. */
  bubble?: ReaderBubbleState | null
  /** O pinyin sobre o texto (VUL-46); sem ele, nunca. */
  readingMode?: ReadingOverTextMode
  /** O "Mostrar pinyin": o pinyin de tudo, enquanto ligado. */
  showAllReadings?: boolean
  /** As palavras em cores alternadas (VUL-58): a cor do texto troca de palavra em palavra. */
  wordColors?: boolean
  /** O toque na palavra mostra a leitura e o significado (VUL-47): só muda o que se anuncia. */
  tapMeaning?: boolean
  /** A leitura "com apoio" (VUL-48): as frases e a tradução de cada uma; null, desligada. */
  sentences?: TextSentence[] | null
  /** A tradução sempre à mostra, sem tocar. */
  translationsShown?: boolean
}>()

/** A dupla de páginas visível, a partir de 0. */
const page = defineModel<number>('page', { default: 0 })

const emit = defineEmits<{
  listen: [word: { start: number; end: number; text: string }]
  mark: [range: { start: number; end: number }]
  /** "Já sei (neste sentido)" numa palavra ou num trecho sem marca. */
  know: [range: { start: number; end: number }]
  /** "Já sei" (true) ou "voltar a estudar" (false) numa marca. */
  known: [markId: number, known: boolean]
  open: [markId: number]
  translate: [request: { start: number; end: number; scope: TranslationScope; phrase: boolean }]
  shadow: [range: { start: number; end: number }]
  /** "Ver a definição": só consulta, nada é gravado. */
  define: [range: { start: number; end: number }]
  closeBubble: []
  /** As páginas mudaram (outro texto, outra letra, outra largura). */
  layout: [layout: { spreads: number; columns: number; perSpread: number }]
  /** A pessoa pediu o pinyin de caracteres que estavam escondidos (o sinal de dúvida). */
  doubt: [characters: { character: string; reading: string }[]]
  /** O trecho da dupla aberta e da seguinte (só na leitura "com apoio"). */
  visible: [range: { start: number; end: number }]
}>()

const STUDIED_TITLE = 'Você já estudou (ou já sabe) um sentido desta palavra'
const KNOWN_TITLE = 'Você já sabe esta palavra neste sentido'
/** Quanto tempo o dedo fica parado na palavra para abrir o menu. */
const LONG_PRESS_MS = 450
/** Quanto o dedo pode se mexer, em px, sem cancelar o "segurar". */
const LONG_PRESS_SLOP = 10
/** O rótulo do menu mostra o trecho até este tamanho. */
const LABEL_MAX = 40
/** No "automático", duas páginas a partir desta largura do livro, em px. */
const TWO_PAGES_MIN = 760
/** Abaixo desta largura, uma página só, mesmo pedindo duas. */
const ONE_PAGE_MAX = 480

const look = computed(() => props.settings ?? READER_DEFAULTS)

/* ---------- o pinyin sobre o texto (VUL-46) ---------- */
const readingMode = computed<ReadingOverTextMode>(() => props.readingMode ?? 'nunca')
/** Se as palavras levam a leitura por cima (à vista ou só guardando o lugar). */
const withReadings = computed(() => readingOverText(readingMode.value, props.showAllReadings))
/** As palavras (pelo início) em que a pessoa tocou: o pinyin escondido aparece. */
const revealed = ref(new Set<number>())

function shown(char: CharReading, token: AnalyzedToken) {
  return readingVisible(char, readingMode.value, {
    showAll: props.showAllReadings,
    revealed: revealed.value.has(token.start),
  })
}

/** Tocar na palavra mostra o pinyin escondido dela e avisa a dúvida. */
function reveal(token: AnalyzedToken) {
  if (readingMode.value !== 'novos' || props.showAllReadings || revealed.value.has(token.start)) return
  const hidden = (token.chars ?? []).filter((char) => char.hidden && char.reading !== null)
  if (hidden.length === 0) return
  revealed.value = new Set(revealed.value).add(token.start)
  emit('doubt', hidden.map((char) => ({ character: char.char, reading: char.reading! })))
}

/*
 * ---------- as palavras em cores (VUL-58) ----------
 * Palavra sim, palavra não, na ordem do texto. A conta segue através da
 * pontuação: recomeçar a cada frase deixaria a primeira palavra sempre escura.
 */
const alternate = computed(() => {
  const result = new Set<number>()
  if (!props.wordColors) return result
  let words = 0
  props.tokens.forEach((token, index) => {
    if (!token.isWord) return
    if (words % 2 === 1) result.add(index)
    words++
  })
  return result
})

/*
 * ---------- a tradução embaixo de cada frase (VUL-48) ----------
 * A tradução entra depois do token em que a frase termina (`cut`: até onde
 * o token é da frase). O espaço que vem depois da frase sai, porque a
 * frase seguinte já começa numa linha nova; das quebras de linha, uma sai
 * (a tradução já quebrou) e as outras ficam, para o parágrafo continuar
 * separado.
 */
const translationBreaks = computed(() => {
  const at = new Map<number, { sentence: TextSentence; cut: number }>()
  const gaps = new Set<number>()
  const list = props.sentences
  if (!list?.length) return { at, gaps }
  let index = 0
  for (const sentence of list) {
    while (index < props.tokens.length && props.tokens[index]!.end < sentence.end) index++
    const token = props.tokens[index]
    if (!token || token.start >= sentence.end) continue
    const cut = token.isWord ? token.text.length : sentence.end - token.start
    at.set(index, { sentence, cut })
    const next = props.tokens[index + 1]
    if (cut >= token.text.length && next && !next.isWord) gaps.add(index + 1)
  }
  return { at, gaps }
})

/** Tira o espaço do começo do trecho e uma das quebras de linha (a tradução já quebrou). */
function afterBreak(text: string) {
  const lead = /^\s*/.exec(text)?.[0] ?? ''
  const lines = lead.split('\n').length - 1
  return '\n'.repeat(Math.max(0, lines - 1)) + text.slice(lead.length)
}

/** O texto de um token que não é palavra, até o fim da frase (se ela termina nele). */
function leading(token: AnalyzedToken, index: number) {
  const cut = translationBreaks.value.at.get(index)?.cut
  const text = cut !== undefined ? token.text.slice(0, cut) : token.text
  return translationBreaks.value.gaps.has(index) ? afterBreak(text) : text
}

/** O resto do token depois do fim da frase (o espaço até a próxima), ou null. */
function trailing(token: AnalyzedToken, index: number) {
  const cut = translationBreaks.value.at.get(index)?.cut
  if (cut === undefined || cut >= token.text.length) return null
  return afterBreak(token.text.slice(cut)) || null
}

/** As traduções que a pessoa abriu (pelo início da frase). */
const shownTranslations = ref(new Set<number>())

function translationShown(sentence: TextSentence) {
  return !!props.translationsShown || shownTranslations.value.has(sentence.start)
}

function toggleTranslation(sentence: TextSentence) {
  if (props.translationsShown) return
  const next = new Set(shownTranslations.value)
  if (!next.delete(sentence.start)) next.add(sentence.start)
  shownTranslations.value = next
}

/** A frase do token (para o T na palavra). */
function sentenceOf(token: AnalyzedToken) {
  return props.sentences?.find((sentence) => token.start >= sentence.start && token.end <= sentence.end) ?? null
}

const selection = reactive({ active: false, from: -1, to: -1 })

const low = computed(() => Math.min(selection.from, selection.to))
const high = computed(() => Math.max(selection.from, selection.to))

/** Para cada token coberto por um trecho marcado, a marca do trecho. */
const phraseOf = computed(() => {
  const covered = new Map<number, number>()
  const phrases = props.marks.filter((mark) => mark.kind === 'phrase')
  props.tokens.forEach((token, index) => {
    const phrase = token.isWord
      ? phrases.find((mark) => token.start >= mark.start && token.end <= mark.end)
      : undefined
    if (phrase) covered.set(index, phrase.id)
  })
  return covered
})

const analyzing = computed(
  () => new Set(props.marks.filter((mark) => mark.status === 'analisando').map((mark) => mark.id))
)

/** As marcas com o sentido sabido: azul pastel no texto, no lugar da faixa de "marcada". */
const knownMarks = computed(
  () => new Set(props.marks.filter((mark) => mark.state === 'sabida').map((mark) => mark.id))
)

function classes(token: AnalyzedToken, index: number) {
  const ownMark = token.markId !== null
  const phrase = phraseOf.value.get(index)
  const knownPhrase = !ownMark && phrase !== undefined && knownMarks.value.has(phrase)
  // dentro de um trecho marcado, a palavra sem marca própria leva a cor do trecho
  const state = knownPhrase
    ? 'sabida'
    : token.state === 'estudada' && phrase !== undefined
      ? null
      : token.state
  return {
    [state ?? '']: state !== null,
    phr: !ownMark && phrase !== undefined && !knownPhrase,
    pend: analyzing.value.has(token.markId ?? phrase ?? -1),
    sel: token.isWord && (selecting(index) || inMenu(index)),
    fala: overlaps(token, props.spoken) || overlaps(token, props.hearing),
    alt: alternate.value.has(index),
  }
}

/** Fora da frase do shadowing: apagado. */
function outside(token: { start: number; end: number }) {
  return !!props.focus && !overlaps(token, props.focus)
}

function selecting(index: number) {
  return selection.active && index >= low.value && index <= high.value
}

function inMenu(index: number) {
  const target = menu.target
  return !!target && index >= target.from && index <= target.to
}

function overlaps(token: { start: number; end: number }, range: { start: number; end: number } | null | undefined) {
  return !!range && token.start < range.end && token.end > range.start
}

const root = ref<HTMLElement | null>(null)

function wordElement(index: number) {
  return root.value?.querySelector<HTMLElement>(`[data-i="${index}"]`) ?? null
}

function wordIndexAt(x: number, y: number): number | null {
  const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-i]')
  return element ? Number(element.dataset.i) : null
}

/* ---------- o livro: páginas lado a lado, sem rolar ---------- */
/** A caixa visível do livro (o resto das colunas fica fora, cortado). */
const viewport = ref<HTMLElement | null>(null)
/** A área inteira do livro: a largura que decide uma ou duas páginas (a do livro depende disso). */
const wrap = ref<HTMLElement | null>(null)
const viewportWidth = ref(0)
const geometry = shallowRef<BookGeometry>({ width: 0, gap: 0, perSpread: 1 })
const spreads = ref(1)

const perSpread = computed(() => {
  if (viewportWidth.value > 0 && viewportWidth.value < ONE_PAGE_MAX) return 1
  if (look.value.pages === 'uma') return 1
  if (look.value.pages === 'duas') return 2
  return viewportWidth.value >= TWO_PAGES_MIN ? 2 : 1
})

const bookClass = computed(() => ({
  leitura: withReadings.value,
  cores: !!props.wordColors,
  serif: look.value.font === 'serif',
  justificado: look.value.align === 'justificado',
}))

const bookStyle = computed(() => ({
  '--escala': String(look.value.fontScale / 100),
  '--entrelinha': String(READER_LINE_HEIGHTS[look.value.lineHeight]),
  '--colunas': String(perSpread.value),
}))

const proseStyle = computed(() => ({
  transform: `translateX(${-page.value * spreadAdvance(geometry.value)}px)`,
}))

/**
 * A palavra que ancora a leitura: a primeira da dupla visível. Ao
 * recalcular as páginas, o livro abre na dupla em que ela foi parar.
 */
let anchor: number | null = null
let measuring = false

function wordElements() {
  return [...(root.value?.querySelectorAll<HTMLElement>('[data-i]') ?? [])]
}

function firstWordOn(spread: number) {
  const element = wordElements().find((item) => spreadOf(item.offsetLeft, geometry.value) >= spread)
  return element ? Number(element.dataset.i) : null
}

/** Mede o livro de novo e conta as páginas. */
function measure() {
  const box = viewport.value
  const prose = root.value
  if (!box || !prose) return
  viewportWidth.value = wrap.value?.clientWidth ?? box.clientWidth
  const gap = Number.parseFloat(getComputedStyle(prose).columnGap) || 0
  const next: BookGeometry = { width: box.clientWidth, gap, perSpread: perSpread.value }
  geometry.value = next
  const last = prose.lastElementChild as HTMLElement | null
  // sem largura (ainda sem layout, ou escondido), as posições não dizem nada: uma página
  const layout = next.width > 0 ? bookLayout(last?.offsetLeft ?? 0, next) : { columns: 1, spreads: 1 }
  spreads.value = layout.spreads

  const anchored = anchor !== null ? wordElement(anchor) : null
  const target = anchored ? spreadOf(anchored.offsetLeft, next) : page.value
  measuring = true
  page.value = Math.min(layout.spreads - 1, Math.max(0, target))
  void nextTick(() => {
    measuring = false
  })
  emit('layout', { ...layout, perSpread: next.perSpread })
  emitVisible()
}

/** O trecho das palavras da dupla aberta e da seguinte: é o que se traduz. */
function emitVisible() {
  if (!props.sentences) return
  let start = Infinity
  let end = -1
  // sem largura (ainda sem layout), o texto é uma dupla só, como no measure
  const flat = geometry.value.width <= 0
  for (const element of wordElements()) {
    const spread = flat ? 0 : spreadOf(element.offsetLeft, geometry.value)
    if (spread < page.value) continue
    if (spread > page.value + 1) break
    const token = props.tokens[Number(element.dataset.i)]
    if (!token) continue
    start = Math.min(start, token.start)
    end = Math.max(end, token.end)
  }
  if (end > start) emit('visible', { start, end })
}

/** Remede depois que o DOM (e as fontes) se acomodaram. */
function remeasure() {
  void nextTick(() => requestAnimationFrame(measure))
}

watch(page, (value) => {
  const clamped = Math.min(spreads.value - 1, Math.max(0, value))
  if (clamped !== value) {
    page.value = clamped
    return
  }
  // a pessoa virou a página: a âncora passa a ser a primeira palavra da nova dupla
  if (!measuring) anchor = firstWordOn(value)
  emitVisible()
})

watch(() => props.tokens, () => {
  anchor = null
  remeasure()
})
// o pinyin por cima muda a altura das linhas: a página continua na mesma palavra
watch(() => [look.value, perSpread.value, withReadings.value], remeasure, { deep: true })
// a tradução embaixo das frases (ligar, desligar, chegar) muda a altura do texto
watch(() => props.sentences, remeasure)
watch(
  () => props.tokens[0]?.text + String(props.tokens.length),
  () => {
    revealed.value = new Set()
    shownTranslations.value = new Set()
  }
)

/** Vira para a página em que está o elemento (a palavra falada, a de foco). */
function showElement(element: HTMLElement | null) {
  if (!element) return
  const spread = spreadOf(element.offsetLeft, geometry.value)
  if (spread !== page.value) page.value = spread
}

/** A palavra falada, ou o começo da frase do shadowing, fica na página visível. */
watch(
  () => [props.spoken, props.focus] as const,
  ([spoken, focus], previous) => {
    const selector = spoken ? '.w.fala' : focus && focus !== previous?.[1] ? '.w:not(.fora)' : null
    showElement(selector ? (root.value?.querySelector<HTMLElement>(selector) ?? null) : null)
  },
  { flush: 'post' }
)

/** O foco entrou numa palavra (Tab, setas, volta do menu): ela fica na página visível. */
function onFocusIn(event: FocusEvent) {
  const target = event.target as HTMLElement | null
  if (target?.dataset?.i !== undefined) showElement(target)
}

let resizeObserver: ResizeObserver | null = null

/* ---------- o menu de ações ---------- */
interface MenuTarget {
  /** Índices dos tokens, do primeiro ao último do trecho. */
  from: number
  to: number
  /** A marca da palavra, quando ela já está marcada (só numa palavra sozinha). */
  markId: number | null
}

const menu = reactive({
  open: false,
  target: null as MenuTarget | null,
  /** Aberto pelo teclado: ao fechar, o foco volta para a palavra. */
  keyboard: false,
})
/** Quando o menu fechou, para o clique direito que o fechou não abrir o do navegador. */
let closedAt = -Infinity

function openMenu(from: number, to: number, { keyboard = false } = {}) {
  const target = menu.target
  // a tecla de menu também dispara o `contextmenu`: o mesmo pedido não abre duas vezes
  if (menu.open && target?.from === from && target.to === to) return
  const token = props.tokens[from]
  if (!token || !props.tokens[to]) return
  const markId = from === to ? (token.markId ?? phraseOf.value.get(from) ?? null) : null
  Object.assign(menu, { open: true, target: { from, to, markId }, keyboard })
  cursor.value = from
}

function onMenuOpen(open: boolean) {
  if (open) return
  menu.open = false
  menu.target = null
  closedAt = performance.now()
}

/** O texto do trecho, como está na página, para o rótulo do menu. */
function excerpt(target: MenuTarget) {
  const text = props.tokens
    .slice(target.from, target.to + 1)
    .map((token) => token.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > LABEL_MAX ? `${text.slice(0, LABEL_MAX - 1).trimEnd()}…` : text
}

const menuItems = computed<DropdownMenuItem[][]>(() => {
  const target = menu.target
  if (!target) return []
  const first = props.tokens[target.from]
  const last = props.tokens[target.to]
  if (!first || !last) return []
  const markId = target.markId
  const range = { start: first.start, end: last.end }
  const action: DropdownMenuItem =
    markId !== null
      ? { label: 'Abrir o painel', onSelect: () => emit('open', markId) }
      : { label: 'Marcar para estudar', onSelect: () => emit('mark', range) }
  // o saber é do sentido em que a palavra aparece AQUI, nunca da palavra solta
  const know: DropdownMenuItem =
    markId === null
      ? { label: 'Já sei (neste sentido)', onSelect: () => emit('know', range) }
      : knownMarks.value.has(markId)
        ? { label: 'Voltar a estudar', onSelect: () => emit('known', markId, false) }
        : { label: 'Já sei (neste sentido)', onSelect: () => emit('known', markId, true) }
  const phrase = target.from !== target.to
  // o balão abre junto da palavra; vindo do teclado, o foco volta a ela no fim
  const inBubble = (request: () => void) => () => {
    bubbleKeyboard = menu.keyboard
    request()
  }
  const define: DropdownMenuItem = {
    label: 'Ver a definição',
    onSelect: inBubble(() => emit('define', range)),
  }
  const translateTerm: DropdownMenuItem = {
    label: phrase ? 'Traduzir o trecho' : 'Traduzir a palavra',
    onSelect: inBubble(() => emit('translate', { ...range, scope: 'palavra', phrase })),
  }
  const translateSentence: DropdownMenuItem = {
    label: 'Traduzir a frase',
    onSelect: inBubble(() => emit('translate', { ...range, scope: 'frase', phrase })),
  }
  const shadow: DropdownMenuItem = {
    label: 'Shadowing desta frase',
    onSelect: () => emit('shadow', range),
  }
  return [
    [{ type: 'label', label: excerpt(target) }],
    [action, know, define, translateTerm, translateSentence],
    [shadow],
  ]
})

/**
 * A caixa do primeiro ao último token: onde o menu e o balão se apoiam.
 * Com o lado "bottom" e a virada do floating-ui, eles ficam embaixo ou em
 * cima, nunca por cima da palavra. O `getBoundingClientRect` já conta o
 * deslocamento da página.
 */
function rangeReference(first: HTMLElement | null, last: HTMLElement | null) {
  return {
    contextElement: first ?? undefined,
    getBoundingClientRect() {
      const a = first?.getBoundingClientRect() ?? new DOMRect()
      const b = last?.getBoundingClientRect() ?? a
      const left = Math.min(a.left, b.left)
      const top = Math.min(a.top, b.top)
      return new DOMRect(left, top, Math.max(a.right, b.right) - left, Math.max(a.bottom, b.bottom) - top)
    },
  }
}

/**
 * Onde o menu se apoia. A `reference` existe sempre, mesmo sem menu: o Reka
 * só repassa ao posicionamento as props que o conteúdo já tinha ao montar.
 */
const menuContent = computed(() => {
  const target = menu.target
  const first = target ? wordElement(target.from) : null
  const last = target ? wordElement(target.to) : null
  return {
    reference: rangeReference(first, last),
    side: 'bottom' as const,
    align: 'start' as const,
    sideOffset: 6,
    onCloseAutoFocus(event: Event) {
      // sem gatilho, o foco iria para o corpo da página
      event.preventDefault()
      // o balão, aberto pelo menu, fica com o foco
      if (menu.keyboard && !props.bubble) wordElement(cursor.value ?? -1)?.focus({ preventScroll: true })
    },
  }
})

/**
 * Com o menu aberto (modal), o resto da página não recebe o ponteiro: um
 * clique direito fora fecha o menu e não abre o do navegador.
 */
function guardContextMenu(event: MouseEvent) {
  if (!menu.open && performance.now() - closedAt > 400) return
  const target = event.target as Element | null
  if (!target?.closest?.('[data-i]')) event.preventDefault()
}

/* ---------- o balão junto da palavra: definição ou tradução ---------- */
/** O balão veio do menu aberto pelo teclado: ao fechar, o foco volta para a palavra. */
let bubbleKeyboard = false

/** Os índices dos tokens do balão (do primeiro ao último). */
const bubbleTokens = computed(() => {
  const range = props.bubble
  if (!range) return null
  const indexes = props.tokens.flatMap((token, index) =>
    token.isWord && token.start < range.end && token.end > range.start ? [index] : []
  )
  return indexes.length ? { from: indexes[0]!, to: indexes.at(-1)! } : null
})

/** Uma palavra só (não um trecho). */
const bubbleSingle = computed(() => bubbleTokens.value?.from === bubbleTokens.value?.to)

/** A palavra do balão já está marcada aqui: ele oferece o painel. */
const bubbleMark = computed(() => {
  const tokens = bubbleTokens.value
  if (!tokens || tokens.from !== tokens.to) return null
  return props.tokens[tokens.from]?.markId ?? phraseOf.value.get(tokens.from) ?? null
})

const bubbleContent = computed(() => {
  const tokens = bubbleTokens.value
  const first = tokens ? wordElement(tokens.from) : null
  const last = tokens ? wordElement(tokens.to) : null
  return {
    reference: rangeReference(first, last),
    side: 'bottom' as const,
    align: 'start' as const,
    sideOffset: 6,
    onCloseAutoFocus(event: Event) {
      event.preventDefault()
      if (bubbleKeyboard) first?.focus({ preventScroll: true })
    },
  }
})

function onBubbleOpen(open: boolean) {
  if (!open) emit('closeBubble')
}

function markFromBubble() {
  const bubble = props.bubble
  if (!bubble) return
  const term = bubble.kind !== 'traducao' && bubble.view ? bubble.view.term : bubble
  emit('mark', { start: term.start, end: term.end })
  emit('closeBubble')
}

function openFromBubble(markId: number) {
  emit('open', markId)
  emit('closeBubble')
}

/**
 * Sem definição (as palavras gramaticais que o WordNet não cobre): a
 * tradução no sentido da frase, a mesma do menu (IA, só sob pedido). Ela
 * toma o lugar da definição no mesmo balão.
 */
function translateFromBubble(scope: TranslationScope = 'palavra') {
  const bubble = props.bubble
  if (bubble?.kind === 'traducao' || !bubble?.view) return
  const { start, end } = bubble.view.term
  emit('translate', { start, end, scope, phrase: !bubbleSingle.value })
}

/**
 * "Mais", no balão do toque (VUL-47): o menu de sempre da palavra. O balão
 * fecha antes, para o menu não disputar o foco com ele.
 */
async function moreFromBubble() {
  const tokens = bubbleTokens.value
  if (!tokens) return
  const keyboard = bubbleKeyboard
  bubbleKeyboard = false
  emit('closeBubble')
  await nextTick()
  openMenu(tokens.from, tokens.to, { keyboard })
}

/* ---------- ponteiro: clicar, arrastar, segurar ---------- */
let press: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null

function cancelPress() {
  if (press) clearTimeout(press.timer)
  press = null
}

function start(event: PointerEvent, index: number) {
  if (event.button !== 0) return
  event.preventDefault()
  Object.assign(selection, { active: true, from: index, to: index })
  cancelPress()
  if (event.pointerType === 'touch' || event.pointerType === 'pen') {
    press = {
      x: event.clientX,
      y: event.clientY,
      timer: setTimeout(() => {
        press = null
        if (!selection.active || selection.from !== selection.to) return
        selection.active = false
        openMenu(index, index)
      }, LONG_PRESS_MS),
    }
  }
}

function move(event: PointerEvent) {
  if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > LONG_PRESS_SLOP) {
    cancelPress()
  }
  if (!selection.active) return
  const index = wordIndexAt(event.clientX, event.clientY)
  if (index !== null) selection.to = index
}

function finish() {
  cancelPress()
  if (!selection.active) return
  selection.active = false
  // clique numa palavra (marcada ou não): só ouve
  if (low.value === high.value) return listen(low.value)
  // arrastar seleciona o trecho; o menu diz o que fazer com ele
  openMenu(low.value, high.value)
}

function listen(index: number, { keyboard = false } = {}) {
  const token = props.tokens[index]
  if (!token) return
  cursor.value = index
  // o balão do toque (VUL-47), aberto pelo teclado: ao fechar, o foco volta para a palavra
  bubbleKeyboard = keyboard
  reveal(token)
  emit('listen', { start: token.start, end: token.end, text: token.text })
}

/** Clique direito (ou a tecla de menu, que também dispara este evento). */
function onContextMenu(event: MouseEvent, index: number) {
  event.preventDefault()
  cancelPress()
  selection.active = false
  openMenu(index, index)
}

/** Esc cancela um arrastar no meio, sem marcar nada. */
function cancel(event: KeyboardEvent) {
  if (event.key === 'Escape' && selection.active) {
    selection.active = false
    cancelPress()
  }
}

/** O navegador tomou o toque (para rolar a página): não é clique nem arrastar. */
function abandon() {
  selection.active = false
  cancelPress()
}

/* ---------- teclado: uma parada do Tab, as setas andam pelas palavras ---------- */
/** A palavra que recebe o Tab (roving tabindex). */
const cursor = ref<number | null>(null)

const tabStop = computed(() => {
  const current = cursor.value
  if (current !== null && props.tokens[current]?.isWord) return current
  return props.tokens.findIndex((token) => token.isWord)
})

function onKey(event: KeyboardEvent, index: number) {
  if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
    event.preventDefault()
    openMenu(index, index, { keyboard: true })
    return
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    listen(index, { keyboard: true })
    return
  }
  // T: mostra (ou esconde) a tradução da frase da palavra
  if ((event.key === 't' || event.key === 'T') && props.sentences) {
    const sentence = sentenceOf(props.tokens[index]!)
    if (sentence?.translation) {
      event.preventDefault()
      toggleTranslation(sentence)
    }
    return
  }
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (step === 0) return
  event.preventDefault()
  for (let next = index + step; next >= 0 && next < props.tokens.length; next += step) {
    if (props.tokens[next]?.isWord) {
      cursor.value = next
      // o livro não rola: a página vira pelo `focusin`
      wordElement(next)?.focus({ preventScroll: true })
      return
    }
  }
}

onMounted(() => {
  document.addEventListener('pointermove', move)
  document.addEventListener('pointerup', finish)
  document.addEventListener('pointercancel', abandon)
  document.addEventListener('keydown', cancel)
  document.addEventListener('contextmenu', guardContextMenu)
  if (typeof ResizeObserver !== 'undefined' && viewport.value) {
    resizeObserver = new ResizeObserver(() => measure())
    resizeObserver.observe(viewport.value)
    if (wrap.value) resizeObserver.observe(wrap.value)
  }
  // a fonte da web chega depois: as linhas mudam de tamanho
  void document.fonts?.ready.then(() => measure())
  document.fonts?.addEventListener?.('loadingdone', measure)
  remeasure()
})
onBeforeUnmount(() => {
  cancelPress()
  resizeObserver?.disconnect()
  document.fonts?.removeEventListener?.('loadingdone', measure)
  document.removeEventListener('keydown', cancel)
  document.removeEventListener('pointermove', move)
  document.removeEventListener('pointerup', finish)
  document.removeEventListener('pointercancel', abandon)
  document.removeEventListener('contextmenu', guardContextMenu)
})
</script>

<template>
  <div ref="wrap" class="book-wrap">
    <div ref="viewport" class="book" :class="bookClass" :style="bookStyle" :lang="locale">
      <!-- Um span por token, cada um numa linha só: com white-space: pre-wrap,
           qualquer espaço a mais no template apareceria no meio do texto. -->
      <div ref="root" class="prose" :style="proseStyle" role="group" :aria-label="`Texto. Setas andam pelas palavras, Enter ouve${tapMeaning ? ' e mostra o significado' : ''}${sentences ? ', T mostra a tradução da frase' : ''}, a tecla de menu abre as ações.`" @focusin="onFocusIn">
        <template v-for="(token, index) in tokens" :key="token.start"><span :class="token.isWord ? ['w', classes(token, index), { fora: outside(token) }] : { fora: outside(token) }" :data-i="token.isWord ? index : undefined" :tabindex="token.isWord ? (index === tabStop ? 0 : -1) : undefined" :title="token.state === 'estudada' ? STUDIED_TITLE : token.state === 'sabida' ? KNOWN_TITLE : undefined" @pointerdown="token.isWord && start($event, index)" @contextmenu="token.isWord && onContextMenu($event, index)" @keydown="token.isWord && onKey($event, index)"><template v-if="withReadings && token.chars"><ruby v-for="(char, k) in token.chars" :key="k">{{ char.char }}<rt :class="{ esc: !shown(char, token) }">{{ char.reading ?? '' }}</rt></ruby></template><template v-else>{{ token.isWord ? token.text : leading(token, index) }}</template></span><span v-if="translationBreaks.at.get(index)" class="trad" :class="{ fora: outside(translationBreaks.at.get(index)!.sentence) }" lang="pt-BR" data-testid="sentence-translation"><span v-if="translationBreaks.at.get(index)!.sentence.translation === null" class="trad-wait">traduzindo…</span><template v-else><span class="trad-text" :class="{ esc: !translationShown(translationBreaks.at.get(index)!.sentence) }" :aria-hidden="!translationShown(translationBreaks.at.get(index)!.sentence)" @click="toggleTranslation(translationBreaks.at.get(index)!.sentence)">{{ translationBreaks.at.get(index)!.sentence.translation }}</span><button v-if="!translationShown(translationBreaks.at.get(index)!.sentence)" type="button" class="trad-show" tabindex="-1" @click="toggleTranslation(translationBreaks.at.get(index)!.sentence)">ver tradução</button></template></span><span v-if="!token.isWord && trailing(token, index)" :class="{ fora: outside(token) }">{{ trailing(token, index) }}</span></template>
      </div>
    </div>

    <UDropdownMenu
      :open="menu.open"
      :items="menuItems"
      :content="menuContent"
      :ui="{ content: 'min-w-44' }"
      @update:open="onMenuOpen"
    />

    <UPopover
      :open="!!bubble && !!bubbleTokens"
      :content="bubbleContent"
      :ui="{ content: 'w-80 max-w-[calc(100vw-2rem)]' }"
      @update:open="onBubbleOpen"
    >
      <template #content>
        <ReaderBubble
          v-if="bubble"
          :bubble="bubble"
          :locale="locale"
          :single="bubbleSingle"
          :mark-id="bubbleMark"
          @close="emit('closeBubble')"
          @mark="markFromBubble"
          @open="openFromBubble"
          @translate="translateFromBubble()"
          @sentence="translateFromBubble('frase')"
          @more="moreFromBubble"
        />
      </template>
    </UPopover>
  </div>
</template>

<style scoped>
/* Leitor do protótipo (.prose e as marcas w.user, w.alvo, w.trava, w.phr) em forma de livro aberto */
.book-wrap { height: 100%; min-height: 0; }

/*
 * A caixa do livro corta as colunas que não estão na dupla visível
 * (`clip`, e não `hidden`: o foco numa palavra nunca rola a caixa por
 * dentro). A largura acompanha a letra, para a linha não ficar comprida
 * demais na tela larga.
 */
.book {
  --lombada: clamp(32px, 4.5vw, 72px);
  --corpo: clamp(1rem, 1.15vw, 1.3rem);
  --linha: 1.78;
  position: relative; height: 100%; margin: 0 auto;
  max-width: calc(var(--colunas) * 66ch + (var(--colunas) - 1) * var(--lombada));
  overflow: hidden; overflow: clip;
  font-size: calc(var(--corpo) * var(--escala));
  line-height: calc(var(--linha) * var(--entrelinha));
}
/* o chinês: um pouco maior que o inglês (o caractere é denso), mas não muito; a linha fica em ~32 caracteres */
.book:lang(zh) { --corpo: clamp(1.125rem, 1.3vw, 1.5rem); --linha: 1.95; letter-spacing: .04em; max-width: calc(var(--colunas) * 32em + (var(--colunas) - 1) * var(--lombada)); }
/* com o pinyin por cima, a linha cresce para ele caber (à vista ou não) */
.book.leitura:lang(zh) { --linha: 2.55; }
.prose ruby { ruby-position: over; ruby-align: center; }
.prose rt {
  font-family: 'Manrope', system-ui, sans-serif; font-size: .46em; line-height: 1.1;
  letter-spacing: 0; color: var(--fumaca); text-align: center;
}
/* escondido: guarda o lugar, para a página não mudar quando o caractere perde ou ganha o pinyin */
.prose rt.esc { visibility: hidden; }
.book.serif { font-family: 'Literata', Georgia, 'Times New Roman', serif; }
.book.serif:lang(zh) { font-family: 'Noto Serif SC', 'Songti SC', 'SimSun', serif; }

/* as colunas enchem uma por vez (column-fill: auto); a régua do meio é a lombada */
.prose {
  position: relative; height: 100%;
  column-count: var(--colunas); column-gap: var(--lombada); column-fill: auto;
  column-rule: 1px solid var(--nevoa);
  white-space: pre-wrap; overflow-wrap: anywhere;
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: pan-y;
  transition: transform .32s ease;
}
.book.justificado .prose { text-align: justify; hyphens: auto; }
@media (prefers-reduced-motion: reduce) { .prose { transition: none; } }

.w { cursor: pointer; transition: background .12s; border-radius: 2px; }
.w:focus { outline: none; }
.w:focus-visible { outline: 2px solid var(--tinta); outline-offset: 2px; }
.book:lang(zh) .w { padding: .08em 0; }

/* o box-shadow preenche o espaço entre palavras vizinhas marcadas */
.w:hover, .w.sel { background: var(--mk-sel); box-shadow: -.22em 0 0 var(--mk-sel), .22em 0 0 var(--mk-sel); }

/*
 * as palavras em cores (VUL-58): palavra sim, palavra não, a tinta azul
 * acinzentada. Só a cor do texto, sem mudar nada da página. O :where deixa
 * a regra fraca: as marcas e a fala, abaixo, ganham dela. O pinyin
 * acompanha a cor da palavra, um pouco mais claro.
 */
:where(.book.cores) .w.alt { color: var(--tinta-alt); }
:where(.book.cores) .prose rt { color: inherit; opacity: .72; }

.w.user, .w.phr {
  background: var(--mk-user); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-user), .22em 0 0 var(--mk-user);
  text-decoration: underline dotted 1px; text-decoration-color: var(--mk-ink); text-underline-offset: 3px;
}
.w.alvo {
  background: var(--mk-alvo); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-alvo), .22em 0 0 var(--mk-alvo);
  text-decoration: underline solid 2px; text-decoration-color: var(--mk-ink); text-underline-offset: 3px;
}
.w.trava {
  background: var(--mk-trava); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-trava), .22em 0 0 var(--mk-trava);
  text-decoration: underline dashed 1px; text-decoration-color: var(--mk-ink); text-underline-offset: 3px;
}
/* já sei neste sentido: azul pastel, sem sublinhado (não é mais estudo) */
.w.sabida {
  background: var(--mk-sabida); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-sabida), .22em 0 0 var(--mk-sabida);
}
/* já estudou um sentido desta palavra (sem marca aqui): só um sublinhado leve e neutro */
.w.estudada {
  text-decoration: underline solid 1px; text-decoration-color: var(--cinza); text-underline-offset: 4px;
}
/* esperando a análise do sentido */
.w.pend { animation: pend 1.4s ease-in-out infinite; }
@keyframes pend { 50% { opacity: .55; } }
@media (prefers-reduced-motion: reduce) { .w.pend { animation: none; opacity: .7; } }
.w.sel { color: inherit; }

/*
 * a tradução embaixo da frase (VUL-48): menor, apagada, na fonte da
 * interface. Escondida, guarda o lugar (a página não muda ao mostrar), e o
 * "ver tradução" fica por cima.
 */
/* break-before: avoid: a tradução não começa a coluna seguinte longe da frase dela */
.trad {
  display: block; position: relative; break-inside: avoid; break-before: avoid;
  margin: .1em 0 .55em; white-space: normal; text-align: left; hyphens: manual;
  font-family: 'Manrope', system-ui, sans-serif; font-size: .74em; line-height: 1.45;
  letter-spacing: 0; color: var(--fumaca);
}
.trad-text { cursor: pointer; }
.trad-text.esc { visibility: hidden; }
.trad-wait { color: var(--cinza); font-style: italic; }
.trad-show {
  position: absolute; top: 0; left: 0; padding: 0; border: 0; background: none;
  font: inherit; color: var(--cinza); cursor: pointer;
  text-decoration: underline dotted 1px; text-underline-offset: 3px;
}
.trad-show:hover { color: var(--tinta); }

/* shadowing: só a frase em treino fica no tom normal */
.fora { opacity: .35; transition: opacity .2s; }
@media (prefers-reduced-motion: reduce) { .fora { transition: none; } }

/* a palavra falada no "Ouvir tudo", ou a que toca depois de um clique: roxo pastel, que só cobre a cor da marca enquanto é falada (o verde fica guardado para outro cenário) */
.w.fala {
  background: var(--mk-fala); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-fala), .22em 0 0 var(--mk-fala);
}
</style>
