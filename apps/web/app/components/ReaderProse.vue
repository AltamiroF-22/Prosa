<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { AnalyzedToken, DefinitionView, TextMark, TranslationScope } from '@prosa/shared'

/**
 * O texto no leitor, do jeito que foi colado (quebras de linha e espaços
 * preservados). Clique (ou toque) numa palavra = ouve a palavra, e só:
 * não marca nem abre painel, inclusive numa palavra marcada. Funciona com
 * mouse e com toque.
 *
 * O menu de ações (VUL-11) abre:
 * - pelo clique direito numa palavra;
 * - por segurar o dedo na palavra (LONG_PRESS_MS), cancelado se o dedo se
 *   mexer (o `touch-action: pan-y` continua deixando rolar);
 * - pela tecla de menu (ou Shift+F10) na palavra com foco;
 * - ao soltar um arrastar sobre várias palavras: arrastar seleciona o
 *   trecho, e o menu decide o que fazer com ele.
 *
 * O menu abre junto da palavra (ou do trecho), sem cobri-la, e só mostra o
 * que cabe: "Abrir o painel" numa palavra marcada, "Marcar para estudar" no
 * resto; "Já sei (neste sentido)", ou "Voltar a estudar" numa marca sabida
 * (VUL-14); e sempre "Traduzir a palavra" (ou "o trecho": no sentido da frase) e
 * "Traduzir a frase" (a frase em que ela aparece), da VUL-22; e "Ver a
 * definição" (VUL-19), que abre um popover junto da palavra com as
 * definições do dicionário e a classe gramatical de cada sentido, sem criar
 * nada, e dali marca para estudar. Esc ou clicar fora fecha sem fazer nada; Esc também
 * cancela um arrastar no meio. As outras ações entram pelas sub-issues da
 * VUL-11.
 *
 * Pelo teclado, o texto é uma parada só do Tab: as setas andam pelas
 * palavras e Enter (ou espaço) ouve a palavra.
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
 * pastel, e o texto rola para ela não sair da tela. Numa palavra marcada,
 * o roxo cobre a cor da marca só enquanto ela é falada; o sublinhado da
 * marca continua.
 */
const props = defineProps<{
  tokens: AnalyzedToken[]
  marks: TextMark[]
  locale: string
  spoken?: { start: number; end: number } | null
  hearing?: { start: number; end: number } | null
  /** A frase do shadowing: o resto do texto se apaga. */
  focus?: { start: number; end: number } | null
  /** A consulta do "Ver a definição": `view` nulo enquanto busca. */
  definition?: { start: number; end: number; view: DefinitionView | null } | null
}>()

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
  closeDefinition: []
}>()

const STUDIED_TITLE = 'Você já estudou (ou já sabe) um sentido desta palavra'
const KNOWN_TITLE = 'Você já sabe esta palavra neste sentido'
/** Quanto tempo o dedo fica parado na palavra para abrir o menu. */
const LONG_PRESS_MS = 450
/** Quanto o dedo pode se mexer, em px, sem cancelar o "segurar". */
const LONG_PRESS_SLOP = 10
/** O rótulo do menu mostra o trecho até este tamanho. */
const LABEL_MAX = 40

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
  }
}

/** Fora da frase do shadowing: apagado. */
function outside(token: AnalyzedToken) {
  return !!props.focus && !overlaps(token, props.focus)
}

function selecting(index: number) {
  return selection.active && index >= low.value && index <= high.value
}

function inMenu(index: number) {
  const target = menu.target
  return !!target && index >= target.from && index <= target.to
}

function overlaps(token: AnalyzedToken, range: { start: number; end: number } | null | undefined) {
  return !!range && token.start < range.end && token.end > range.start
}

/* ---------- a palavra falada não sai da tela ---------- */
const root = ref<HTMLElement | null>(null)
/** Margem, em px, do topo e do pé da tela: a palavra passou dela, o texto rola. */
const SCROLL_MARGIN = 96

/** A palavra falada, ou o começo da frase do shadowing, fica na tela. */
watch(
  () => [props.spoken, props.focus] as const,
  ([spoken, focus], previous) => {
    const selector = spoken ? '.w.fala' : focus && focus !== previous?.[1] ? '.w:not(.fora)' : null
    const element = selector ? root.value?.querySelector<HTMLElement>(selector) : null
    if (!element) return
    const rect = element.getBoundingClientRect()
    if (rect.top >= SCROLL_MARGIN && rect.bottom <= window.innerHeight - SCROLL_MARGIN) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    element.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  },
  { flush: 'post' }
)

function wordElement(index: number) {
  return root.value?.querySelector<HTMLElement>(`[data-i="${index}"]`) ?? null
}

function wordIndexAt(x: number, y: number): number | null {
  const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-i]')
  return element ? Number(element.dataset.i) : null
}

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
  const translateTerm: DropdownMenuItem = {
    label: phrase ? 'Traduzir o trecho' : 'Traduzir a palavra',
    onSelect: () => emit('translate', { ...range, scope: 'palavra', phrase }),
  }
  const translateSentence: DropdownMenuItem = {
    label: 'Traduzir a frase',
    onSelect: () => emit('translate', { ...range, scope: 'frase', phrase }),
  }
  const define: DropdownMenuItem = {
    label: 'Ver a definição',
    onSelect: () => {
      definitionKeyboard = menu.keyboard
      emit('define', range)
    },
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

/** A caixa do primeiro ao último token: onde o menu e o popover se apoiam. */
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

/* ---------- o popover do "Ver a definição" ---------- */
/** O popover veio do menu aberto pelo teclado: ao fechar, o foco volta para a palavra. */
let definitionKeyboard = false

/** WordNet: n, v, a (e s, adjetivo satélite), r. */
const PART_OF_SPEECH: Record<string, string> = {
  n: 'substantivo',
  v: 'verbo',
  a: 'adjetivo',
  s: 'adjetivo',
  r: 'advérbio',
}
const partOfSpeech = (code: string) => PART_OF_SPEECH[code] ?? code

/** Os índices dos tokens consultados (do primeiro ao último). */
const definitionTokens = computed(() => {
  const range = props.definition
  if (!range) return null
  const indexes = props.tokens.flatMap((token, index) =>
    token.isWord && token.start < range.end && token.end > range.start ? [index] : []
  )
  return indexes.length ? { from: indexes[0]!, to: indexes.at(-1)! } : null
})

/** A palavra consultada já está marcada aqui: o popover oferece o painel. */
const definitionMark = computed(() => {
  const tokens = definitionTokens.value
  if (!tokens || tokens.from !== tokens.to) return null
  return props.tokens[tokens.from]?.markId ?? phraseOf.value.get(tokens.from) ?? null
})

const definitionContent = computed(() => {
  const tokens = definitionTokens.value
  const first = tokens ? wordElement(tokens.from) : null
  const last = tokens ? wordElement(tokens.to) : null
  return {
    reference: rangeReference(first, last),
    side: 'bottom' as const,
    align: 'start' as const,
    sideOffset: 6,
    onCloseAutoFocus(event: Event) {
      event.preventDefault()
      if (definitionKeyboard) first?.focus({ preventScroll: true })
    },
  }
})

function onDefinitionOpen(open: boolean) {
  if (!open) emit('closeDefinition')
}

function markFromDefinition() {
  const range = props.definition
  if (!range) return
  emit('mark', range.view ? { start: range.view.term.start, end: range.view.term.end } : range)
  emit('closeDefinition')
}

/** Uma palavra só (não um trecho). */
const definitionSingle = computed(() => definitionTokens.value?.from === definitionTokens.value?.to)

/**
 * Sem definição (as palavras gramaticais que o WordNet não cobre): a
 * tradução no sentido da frase, a mesma do menu (IA, só sob pedido).
 */
function translateFromDefinition() {
  const view = props.definition?.view
  if (!view) return
  const { start, end } = view.term
  emit('translate', { start, end, scope: 'palavra', phrase: !definitionSingle.value })
  emit('closeDefinition')
}

function openFromDefinition(markId: number) {
  emit('open', markId)
  emit('closeDefinition')
}

/**
 * Onde o menu se apoia: a caixa da palavra (ou do primeiro ao último
 * token do trecho). Com o lado "bottom" e a virada do floating-ui, ele
 * fica embaixo ou em cima, nunca por cima da palavra.
 *
 * A `reference` existe sempre, mesmo sem menu: o Reka só repassa ao
 * posicionamento as props que o conteúdo já tinha ao montar.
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
      // o popover da definição, aberto pelo menu, fica com o foco
      if (menu.keyboard && !props.definition) wordElement(cursor.value ?? -1)?.focus({ preventScroll: true })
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

function listen(index: number) {
  const token = props.tokens[index]
  if (!token) return
  cursor.value = index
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
    listen(index)
    return
  }
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (step === 0) return
  event.preventDefault()
  for (let next = index + step; next >= 0 && next < props.tokens.length; next += step) {
    if (props.tokens[next]?.isWord) {
      cursor.value = next
      wordElement(next)?.focus()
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
})
onBeforeUnmount(() => {
  cancelPress()
  document.removeEventListener('keydown', cancel)
  document.removeEventListener('pointermove', move)
  document.removeEventListener('pointerup', finish)
  document.removeEventListener('pointercancel', abandon)
  document.removeEventListener('contextmenu', guardContextMenu)
})
</script>

<template>
  <div>
    <!-- Um span por token, cada um numa linha só: com white-space: pre-wrap,
         qualquer espaço a mais no template apareceria no meio do texto. -->
    <div ref="root" class="prose" :lang="locale" role="group" aria-label="Texto. Setas andam pelas palavras, Enter ouve, a tecla de menu abre as ações.">
      <span v-for="(token, index) in tokens" :key="token.start" :class="token.isWord ? ['w', classes(token, index), { fora: outside(token) }] : { fora: outside(token) }" :data-i="token.isWord ? index : undefined" :tabindex="token.isWord ? (index === tabStop ? 0 : -1) : undefined" :title="token.state === 'estudada' ? STUDIED_TITLE : token.state === 'sabida' ? KNOWN_TITLE : undefined" @pointerdown="token.isWord && start($event, index)" @contextmenu="token.isWord && onContextMenu($event, index)" @keydown="token.isWord && onKey($event, index)">{{ token.text }}</span>
    </div>

    <UDropdownMenu
      :open="menu.open"
      :items="menuItems"
      :content="menuContent"
      :ui="{ content: 'min-w-44' }"
      @update:open="onMenuOpen"
    />

    <UPopover
      :open="!!definition && !!definitionTokens"
      :content="definitionContent"
      :ui="{ content: 'w-80 max-w-[calc(100vw-2rem)]' }"
      @update:open="onDefinitionOpen"
    >
      <template #content>
        <div v-if="definition" class="definition" aria-live="polite" data-testid="definition">
          <div class="definition-top">
            <span class="lbl">Definição</span>
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-x"
              aria-label="Fechar a definição"
              @click="emit('closeDefinition')"
            />
          </div>
          <template v-if="definition.view">
            <p class="term" :lang="locale">
              {{ definition.view.term.text }}
            </p>
            <ol v-if="definition.view.senses.length" class="senses" :lang="locale">
              <li v-for="(sense, index) in definition.view.senses" :key="index">
                <span v-if="sense.partOfSpeech" class="pos" lang="pt-BR">{{ partOfSpeech(sense.partOfSpeech) }}</span>
                {{ sense.gloss }}
              </li>
            </ol>
            <p v-else-if="definition.view.lexeme" class="none">
              O dicionário tem {{ definitionSingle ? 'esta palavra' : 'este trecho' }}, mas sem definição: o WordNet só define substantivos, verbos, adjetivos e advérbios (palavras como “the”, “of”, “that” ficam de fora).
            </p>
            <p v-else class="none">
              O dicionário não tem {{ definitionSingle ? 'esta palavra' : 'este trecho' }}.
            </p>
          </template>
          <p v-else class="pending">
            Procurando no dicionário…
          </p>
          <div class="definition-actions">
            <UButton
              v-if="definition.view && definition.view.senses.length === 0"
              size="xs"
              variant="ghost"
              @click="translateFromDefinition"
            >
              {{ definitionSingle ? 'Traduzir a palavra' : 'Traduzir o trecho' }}
            </UButton>
            <UButton
              v-if="definitionMark !== null"
              size="xs"
              variant="outline"
              @click="openFromDefinition(definitionMark)"
            >
              Abrir o painel
            </UButton>
            <UButton v-else size="xs" variant="outline" @click="markFromDefinition">
              Marcar para estudar
            </UButton>
          </div>
        </div>
      </template>
    </UPopover>
  </div>
</template>

<style scoped>
/* Leitor do protótipo (.prose e as marcas w.user, w.alvo, w.trava, w.phr) */
.prose {
  font-size: clamp(1rem, 1.15vw, 1.3rem); line-height: 1.78; max-width: 62ch;
  white-space: pre-wrap; overflow-wrap: anywhere;
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: pan-y;
}
.prose:lang(zh) { font-size: clamp(1.5rem, 1.9vw, 2.1rem); line-height: 2.1; letter-spacing: .05em; max-width: 24em; }

.w { cursor: pointer; transition: background .12s; border-radius: 2px; }
.w:focus { outline: none; }
.w:focus-visible { outline: 2px solid var(--tinta); outline-offset: 2px; }
.prose:lang(zh) .w { padding: .08em 0; }

/* o box-shadow preenche o espaço entre palavras vizinhas marcadas */
.w:hover, .w.sel { background: var(--mk-sel); box-shadow: -.22em 0 0 var(--mk-sel), .22em 0 0 var(--mk-sel); }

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

/* o popover do "Ver a definição" */
.definition { padding: 10px 14px 12px; }
.definition-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
.definition .term { font-size: 1rem; font-weight: 500; letter-spacing: -.01em; margin-bottom: 8px; }
.definition .term:lang(zh) { font-size: 1.4rem; }
.definition .senses {
  list-style: decimal; padding-left: 1.2em; max-height: 16rem; overflow-y: auto;
  font-size: 0.8125rem; line-height: 1.5; color: var(--tinta);
}
.definition .senses li + li { margin-top: 5px; }
.definition .pos { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--fumaca); margin-right: 4px; }
.definition .none { font-size: 0.8125rem; color: var(--fumaca); }
.definition .pending { font-size: 0.7812rem; color: var(--cinza); animation: pend 1.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .definition .pending { animation: none; } }
.definition-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 12px; }

/* shadowing: só a frase em treino fica no tom normal */
.fora { opacity: .35; transition: opacity .2s; }
@media (prefers-reduced-motion: reduce) { .fora { transition: none; } }

/* a palavra falada no "Ouvir tudo", ou a que toca depois de um clique: roxo pastel, que só cobre a cor da marca enquanto é falada (o verde fica guardado para outro cenário) */
.w.fala {
  background: var(--mk-fala); color: var(--mk-ink);
  box-shadow: -.22em 0 0 var(--mk-fala), .22em 0 0 var(--mk-fala);
}
</style>
