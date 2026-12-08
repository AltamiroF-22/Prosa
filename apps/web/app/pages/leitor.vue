<script setup lang="ts">
import { FetchError } from 'ofetch'
import {
  getLanguageAdapter,
  isLanguageCode,
  TRANSLATION_ERROR_CODES,
  type DefinitionView,
  type MarkView,
  type SentenceTranslationView,
  type TranslationScope,
  type TextView,
  type TranslationUnavailable,
  type UnmarkResult,
  type WordTranslationView,
} from '@prosa/shared'

useHead({ title: 'Leitor — Prosa' })

const route = useRoute()
const preferences = usePreferencesStore()
const reading = useReadingApi()
const readAloud = useReadAloud()
const toast = useToast()
const shadowing = useShadowing({
  onNotice: (message) => toast.add({ title: message, color: 'neutral' }),
})

const LAST_TEXT_KEY = 'prosa.leitor.ultimo'
/** Por quanto tempo o "Desfazer" fica na tela depois de marcar. */
const UNDO_MS = 6000
/** De quanto em quanto tempo o painel pergunta se a análise do sentido terminou. */
const POLL_MS = 2000
const POLL_MAX = 45

const view = ref<TextView | null>(null)
const loading = ref(false)
const error = ref('')
/** Marcas feitas (ou abertas) desde que o texto foi aberto, da mais nova para a mais antiga. */
const sessionMarks = ref<MarkView[]>([])
const marking = ref(false)

const adapter = computed(() =>
  getLanguageAdapter(view.value?.text.language ?? preferences.language)
)

const textId = computed(() => {
  const raw = Number(route.query.texto)
  if (Number.isInteger(raw) && raw > 0) return raw
  const last = Number(readStored(LAST_TEXT_KEY))
  return Number.isInteger(last) && last > 0 ? last : null
})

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

watch(textId, (id) => id && load(id), { immediate: true })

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
    await reload()
    // marcar é instantâneo; dá para voltar atrás por alguns segundos
    toast.add({
      title: markedTitle(mark, known),
      duration: UNDO_MS,
      actions: [
        { label: 'Desfazer', size: 'xs', variant: 'outline', onClick: () => undo(mark.occurrence.id) },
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

/** Clique numa marca do texto: abre o painel dela. */
async function onOpen(markId: number) {
  try {
    show(await reading.getMark(markId))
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

/* ---------- traduzir a palavra ou a frase (menu), só sob pedido ---------- */
/** A tradução no topo do painel: pedida (sem resultado ainda) ou pronta. */
type TranslationCard =
  | { id: number; scope: 'palavra'; title: string; view: WordTranslationView | null }
  | { id: number; scope: 'frase'; title: string; view: SentenceTranslationView | null }
const translation = shallowRef<TranslationCard | null>(null)
let translationId = 0

/** O motivo que o servidor deu (sem IA, no limite…) ou a mensagem de sempre. */
function translationError(cause: unknown) {
  const data = cause instanceof FetchError ? (cause.data as TranslationUnavailable | undefined) : undefined
  if (data && (TRANSLATION_ERROR_CODES as readonly string[]).includes(data.code)) return data.message
  return apiErrorMessage(cause)
}

/**
 * Em português, no topo do painel:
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
  const id = ++translationId
  const textId = view.value.text.id
  const { start, end } = request
  try {
    if (request.scope === 'palavra') {
      const title = request.phrase ? 'Tradução do trecho' : 'Tradução da palavra'
      translation.value = { id, scope: 'palavra', title, view: null }
      const result = await reading.translateWord(textId, start, end)
      if (translation.value?.id === id) translation.value = { id, scope: 'palavra', title, view: result }
    } else {
      const title = 'Tradução da frase'
      translation.value = { id, scope: 'frase', title, view: null }
      const result = await reading.translateSentence(textId, start, end)
      if (translation.value?.id === id) translation.value = { id, scope: 'frase', title, view: result }
    }
  } catch (cause) {
    if (translation.value?.id !== id) return
    translation.value = null
    toast.add({ title: translationError(cause), color: 'neutral' })
  }
}

function closeTranslation() {
  translationId++
  translation.value = null
}

/* ---------- ver a definição (menu): só consulta ---------- */
/** A consulta aberta no popover: `view` nulo enquanto busca. */
const definition = shallowRef<{ id: number; start: number; end: number; view: DefinitionView | null } | null>(null)
let definitionId = 0

/**
 * As definições do dicionário, com a classe gramatical, num popover junto
 * da palavra. Não cria card nem ocorrência, não chama a IA e não conta como
 * ajuda; dali dá para marcar para estudar.
 */
async function onDefine(range: { start: number; end: number }) {
  if (!view.value) return
  const id = ++definitionId
  definition.value = { id, ...range, view: null }
  try {
    const result = await reading.definition(view.value.text.id, range.start, range.end)
    if (definition.value?.id === id) definition.value = { id, ...range, view: result }
  } catch (cause) {
    if (definition.value?.id !== id) return
    definition.value = null
    toast.add({ title: apiErrorMessage(cause), color: 'error' })
  }
}

function closeDefinition() {
  definitionId++
  definition.value = null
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
 * tudo" pausa, e continua de onde estava.
 */
async function onListen(word: { start: number; end: number; text: string }) {
  // no meio de um passo do shadowing, a palavra esperaria a vez
  if (shadowing.active.value && shadowing.phase.value !== 'escolha') return
  if (readAloud.status.value === 'tocando') readAloud.pause()
  const range = { start: word.start, end: word.end }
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

/* ---------- progresso de leitura ---------- */
const doc = ref<HTMLElement | null>(null)
const progress = ref(0)
let saved = 0
let saveTimer: ReturnType<typeof setTimeout> | undefined

function measure() {
  const element = doc.value
  if (!element || !view.value) return
  const rect = element.getBoundingClientRect()
  const seen = rect.height <= 0 ? 1 : (window.innerHeight - rect.top) / rect.height
  const pct = Math.max(0, Math.min(100, Math.round(seen * 100)))
  if (pct > progress.value) progress.value = pct
}

watch(progress, (value) => {
  if (!view.value || value <= saved) return
  clearTimeout(saveTimer)
  const id = view.value.text.id
  saveTimer = setTimeout(async () => {
    try {
      await reading.saveProgress(id, value)
      saved = value
    } catch {
      // sem rede: tenta de novo na próxima rolagem
    }
  }, 800)
})

watch(view, (current, previous) => {
  // outro texto: a leitura do anterior para
  if (current?.text.id !== previous?.text.id) {
    readAloud.stop()
    wordAudio.stop()
    shadowing.close()
    closeTranslation()
    closeDefinition()
  }
  if (current && current.text.id !== previous?.text.id) {
    progress.value = current.text.progress
    saved = current.text.progress
    nextTick(measure)
  }
})

onMounted(() => window.addEventListener('scroll', measure, { passive: true }))
onBeforeUnmount(() => {
  window.removeEventListener('scroll', measure)
  readAloud.stop()
  wordAudio.stop()
})

const KIND_LABELS = { texto: 'texto', conversa: 'conversa', legenda: 'legenda' } as const
</script>

<template>
  <section>
    <header class="head">
      <div>
        <span class="lbl">Leitor</span>
        <h1 :lang="view ? adapter.locale : undefined">
          {{ view?.text.title ?? 'Lendo' }}
        </h1>
        <p v-if="view" class="meta">
          {{ KIND_LABELS[view.text.kind] }} · {{ view.text.wordCount }} palavras ·
          <span title="Conta a palavra marcada aqui como “já sei” (o sentido é o certo); a sem marca conta pelo melhor card dela">{{ view.text.coverage }}% cobertura aproximada</span>
          <template v-if="view.text.url">
            · <a :href="view.text.url" target="_blank" rel="noopener noreferrer">origem</a>
          </template>
        </p>
      </div>
      <div v-if="view" class="progress">
        <div
          class="bar"
          role="progressbar"
          :aria-valuenow="progress"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-label="Progresso de leitura"
        >
          <i :style="{ width: `${progress}%` }" />
        </div>
        <div class="lbl">
          {{ progress }}% lido
        </div>
      </div>
    </header>

    <div v-if="!textId" class="empty">
      Nenhum texto aberto.<br>
      <NuxtLink to="/fontes" class="text-tinta underline underline-offset-4">
        Escolha ou cole um texto em Fontes
      </NuxtLink>
    </div>
    <p v-else-if="error" role="alert" class="text-sm text-error">
      {{ error }}
      <NuxtLink to="/fontes" class="text-tinta underline underline-offset-4">Voltar às fontes</NuxtLink>
    </p>
    <p v-else-if="loading" class="text-fumaca">
      Abrindo o texto…
    </p>

    <div v-else-if="view" class="reader">
      <div ref="doc" class="reader-doc">
        <ReaderShadowing v-if="shadowing.active.value" :shadowing="shadowing" />
        <div v-else class="tools">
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
          <span v-else class="lbl">ouça uma vez antes de ler</span>
          <UButton size="sm" variant="outline" class="ms-auto" @click="startShadowing()">
            Shadowing
          </UButton>
        </div>

        <ReaderProse
          :tokens="view.tokens"
          :marks="view.marks"
          :locale="adapter.locale"
          :spoken="shadowing.active.value ? shadowing.spoken.value : readAloud.spoken.value"
          :hearing="hearing"
          :focus="shadowing.sentence.value"
          :definition="definition"
          @listen="onListen"
          @mark="onMark"
          @know="onKnow"
          @known="onKnown"
          @open="onOpen"
          @translate="onTranslate"
          @shadow="onShadow"
          @define="onDefine"
          @close-definition="closeDefinition"
        />

        <div class="reader-hint">
          Clique = ouve a palavra · clique direito, segurar o dedo ou tecla de menu = ações da palavra (inclusive o shadowing a partir dela) · arraste = seleciona o trecho · Esc fecha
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

      <aside class="panel" aria-label="Marcadas nesta sessão">
        <div v-if="translation" class="translation" aria-live="polite">
          <div class="translation-top">
            <span class="lbl">{{ translation.title }}</span>
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-x"
              aria-label="Fechar a tradução"
              @click="closeTranslation"
            />
          </div>
          <template v-if="translation.scope === 'palavra' && translation.view">
            <p class="term">
              <span :lang="adapter.locale">{{ translation.view.term.text }}</span>
              <span class="arrow" aria-hidden="true">→</span>
              <span class="translated" lang="pt-BR">{{ translation.view.translation }}</span>
            </p>
            <p class="original" :lang="adapter.locale">
              {{ translation.view.sentence.text }}
            </p>
          </template>
          <template v-else-if="translation.scope === 'frase' && translation.view">
            <p class="original" :lang="adapter.locale">
              {{ translation.view.sentence.text }}
            </p>
            <p class="translated" lang="pt-BR">
              {{ translation.view.translation }}
            </p>
          </template>
          <p v-else class="pending">
            Traduzindo…
          </p>
        </div>

        <div class="panel-top">
          <span class="lbl">Marcadas nesta sessão</span>
          <span class="chip">{{ sessionMarks.length }}</span>
        </div>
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
      </aside>
    </div>
  </section>
</template>

<style scoped>
/* Leitor do protótipo (.head, .reader, .reader-doc, .panel, .legend) */
.head {
  display: flex; align-items: flex-end; justify-content: space-between; gap: 24px;
  padding-bottom: 18px; margin-bottom: 26px; border-bottom: 1px solid var(--nevoa);
}
.head .lbl { display: block; margin-bottom: 9px; }
.head h1:lang(zh) { letter-spacing: .02em; }
.meta { color: var(--fumaca); margin-top: 7px; font-family: var(--font-mono); font-size: 0.6875rem; }
.meta a { color: var(--tinta); text-decoration: underline; text-underline-offset: 3px; }
.progress { width: 150px; flex: 0 0 auto; }
.progress .lbl { margin-top: 7px; text-align: right; }

.reader { display: grid; grid-template-columns: minmax(0, 1fr) clamp(300px, 22vw, 420px); gap: 32px; align-items: start; }
.reader-doc { background: var(--papel-quente); border: 1px solid var(--nevoa); border-radius: 14px; padding: 30px 34px; }
.tools { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; }
.reader-hint { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--nevoa); font-size: 0.7812rem; color: var(--cinza); }
.legend { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 12px; font-size: 0.7188rem; color: var(--fumaca); }
.legend i {
  display: inline-block; width: 11px; height: 11px; border-radius: 3px; vertical-align: -1px;
  margin-right: 5px; border: 1px solid var(--nevoa);
}
.legend i.studied { border: 0; border-bottom: 1px solid var(--cinza); border-radius: 0; height: 9px; }

.panel { position: sticky; top: 26px; }
.panel-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }

.translation {
  border: 1px solid var(--nevoa); border-radius: 12px; padding: 10px 15px 14px; margin-bottom: 18px;
  background: var(--sup);
}
.translation-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.translation .original { font-size: 0.7812rem; line-height: 1.5; color: var(--fumaca); }
.translation .original:lang(zh) { font-size: 1rem; }
.translation .translated { margin-top: 8px; font-size: 0.875rem; line-height: 1.55; color: var(--tinta); }
.translation .term { font-size: 1rem; line-height: 1.4; letter-spacing: -.01em; margin-bottom: 8px; }
.translation .term :lang(zh) { font-size: 1.4rem; }
.translation .term .arrow { color: var(--cinza); margin: 0 6px; }
.translation .term .translated { margin-top: 0; font-size: 1rem; font-weight: 500; }
.translation .pending { font-size: 0.7812rem; color: var(--cinza); animation: pend 1.4s ease-in-out infinite; }
@keyframes pend { 50% { opacity: .5; } }
@media (prefers-reduced-motion: reduce) { .translation .pending { animation: none; } }

@media (max-width: 1000px) {
  .reader { grid-template-columns: 1fr; }
  .panel { position: static; }
  .reader-doc { padding: 22px 18px; }
}
</style>
