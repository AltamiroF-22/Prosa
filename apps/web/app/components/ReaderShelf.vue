<script setup lang="ts">
import { getLanguageAdapter, type SourceKind, type SourceSummary } from '@prosa/shared'

/**
 * A estante do leitor (VUL-24): os textos do idioma ativo como livros em
 * prateleiras, cada um com uma capa em cor pastel. É o que o "Leitor" do
 * menu abre: a pessoa escolhe o que vai ler. O último lido fica em destaque.
 */
const props = defineProps<{
  /** O último texto aberto neste navegador, para o "Continuar lendo". */
  lastTextId: number | null
}>()

const preferences = usePreferencesStore()
const reading = useReadingApi()

const adapter = computed(() => getLanguageAdapter(preferences.language))

const sources = ref<SourceSummary[]>([])
const loading = ref(true)
const loadError = ref('')

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    sources.value = await reading.listSources(preferences.language)
  } catch (cause) {
    loadError.value = apiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

watch(() => preferences.language, load, { immediate: true })

const current = computed(() =>
  props.lastTextId === null
    ? null
    : (sources.value.find((source) => source.textId === props.lastTextId) ?? null)
)

/** Quantas capas pastel existem em `main.css` (`--capa-1` …). */
const COVER_COUNT = 7
/** A cor da capa vem da fonte: o mesmo livro tem sempre a mesma cor. */
const coverColor = (source: SourceSummary) => `var(--capa-${(source.id % COVER_COUNT) + 1})`
/** O enfeite da capa (moldura, faixas ou etiqueta), também fixo por livro. */
const DECORATIONS = ['moldura', 'faixas', 'etiqueta'] as const
const coverDecoration = (source: SourceSummary) => `deco-${DECORATIONS[(source.id + Math.floor(source.id / COVER_COUNT)) % DECORATIONS.length]}`

const KIND_LABELS: Record<SourceKind, string> = {
  texto: 'texto',
  conversa: 'conversa',
  legenda: 'legenda',
}

const readTo = (source: SourceSummary) => ({ path: '/leitor', query: { texto: source.textId } })

function readingLabel(source: SourceSummary) {
  if (source.progress >= 100) return 'lido'
  if (source.progress > 0) return `${source.progress}% lido`
  return 'não começado'
}
</script>

<template>
  <section>
    <PageHead label="Leitor" :title="`Sua estante · ${adapter.label}`">
      Escolha o que vai ler. Cada livro é um texto que você colou em Fontes.
    </PageHead>

    <p v-if="loadError" role="alert" class="text-sm text-error">
      {{ loadError }}
    </p>
    <p v-else-if="loading" class="text-fumaca">
      Abrindo a estante…
    </p>
    <div v-else-if="sources.length === 0" class="empty">
      Nada na estante ainda.<br>
      <NuxtLink to="/fontes" class="text-tinta underline underline-offset-4">
        Cole um texto em Fontes para começar
      </NuxtLink>
    </div>

    <template v-else>
      <div v-if="current" class="continue card">
        <NuxtLink
          :to="readTo(current)"
          class="cover cover-lg"
          :class="coverDecoration(current)"
          :style="{ '--capa': coverColor(current) }"
          :aria-label="`Continuar lendo ${current.title}`"
          tabindex="-1"
        >
          <span class="cover-kind">{{ KIND_LABELS[current.kind] }}</span>
          <span class="cover-title" :lang="adapter.locale">{{ current.title }}</span>
          <span v-if="current.author" class="cover-author">{{ current.author }}</span>
          <span class="cover-bar"><i :style="{ width: `${current.progress}%` }" /></span>
        </NuxtLink>
        <div class="continue-text">
          <span class="lbl">Continuar lendo</span>
          <h2 :lang="adapter.locale">
            {{ current.title }}
          </h2>
          <p>
            {{ current.wordCount }} palavras · {{ readingLabel(current) }} ·
            <span title="A palavra sem marca conta pelo melhor card dela: o domínio é do sentido">{{ current.coverage }}% cobertura aproximada</span>
          </p>
          <UButton :to="readTo(current)">
            Continuar de onde parei
          </UButton>
        </div>
      </div>

      <div class="lbl shelf-label">
        {{ sources.length }} {{ sources.length === 1 ? 'livro' : 'livros' }}
      </div>

      <ul class="shelf" aria-label="Estante de textos">
        <li v-for="source in sources" :key="source.id" class="slot">
          <NuxtLink
            :to="readTo(source)"
            class="cover"
            :class="[coverDecoration(source), { current: source.textId === current?.textId }]"
            :style="{ '--capa': coverColor(source) }"
            :title="`${source.title} · ${source.wordCount} palavras · ${readingLabel(source)} · ${source.coverage}% cobertura aproximada`"
          >
            <span class="cover-kind">{{ KIND_LABELS[source.kind] }}</span>
            <span class="cover-title" :lang="adapter.locale">{{ source.title }}</span>
            <span v-if="source.author" class="cover-author">{{ source.author }}</span>
            <span class="cover-foot">
              <span class="cover-bar" role="presentation"><i :style="{ width: `${source.progress}%` }" /></span>
              <span class="cover-progress">{{ readingLabel(source) }}</span>
            </span>
          </NuxtLink>
        </li>
        <li class="slot">
          <NuxtLink to="/fontes" class="cover cover-new">
            <span class="plus" aria-hidden="true">+</span>
            <span>Colar um texto</span>
          </NuxtLink>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
/* ---------- o livro em destaque ---------- */
.continue { display: flex; align-items: center; gap: 28px; margin-bottom: 34px; padding: 24px 28px; }
.continue-text { min-width: 0; }
.continue-text .lbl { display: block; margin-bottom: 8px; }
.continue-text h2 { font-size: 1.375rem; font-weight: 600; letter-spacing: -.02em; }
.continue-text p { font-size: 0.8125rem; color: var(--fumaca); margin: 6px 0 16px; }

/* ---------- a estante: só as prateleiras, na cor da tinta ---------- */
.shelf-label { margin-bottom: 14px; }
/*
 * Os livros têm tamanho fixo, então toda fileira tem a mesma altura: as
 * prateleiras são um fundo que se repete a cada fileira, uma linha firme
 * de ponta a ponta, mesmo na última fileira, que não está cheia.
 */
.shelf {
  --book-w: 150px; --book-h: 222px; --row-gap: 40px; --plank: 3px;
  list-style: none; margin: 0; padding: 0;
  display: grid; grid-template-columns: repeat(auto-fill, var(--book-w));
  column-gap: 30px; row-gap: var(--row-gap);
  background-image: linear-gradient(
    to bottom,
    transparent var(--book-h),
    var(--tinta) var(--book-h), var(--tinta) calc(var(--book-h) + var(--plank)),
    transparent calc(var(--book-h) + var(--plank))
  );
  background-size: 100% calc(var(--book-h) + var(--plank) + var(--row-gap));
  background-repeat: repeat-y;
}
.slot { display: flex; padding-bottom: var(--plank); }

/* ---------- a capa: cor pastel, lombada e textura de tecido ---------- */
.cover {
  position: relative; display: flex; flex-direction: column; gap: 7px;
  width: var(--book-w); height: var(--book-h); padding: 18px 14px 13px 24px;
  color: var(--mk-ink); text-decoration: none;
  border-radius: 2px 6px 6px 2px;
  background-color: var(--capa);
  background-image:
    /* a lombada e a dobra da capa */
    linear-gradient(to right,
      rgb(0 0 0 / .12) 0, rgb(0 0 0 / .05) 6px, rgb(255 255 255 / .45) 7px,
      rgb(0 0 0 / .08) 9px, transparent 13px),
    /* a luz batendo na capa */
    linear-gradient(105deg, rgb(255 255 255 / .28), transparent 45%, rgb(0 0 0 / .04)),
    /* o grão do papel */
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.16'/%3E%3C/svg%3E"),
    /* a trama do tecido */
    repeating-linear-gradient(0deg, rgb(0 0 0 / .025) 0 1px, transparent 1px 3px),
    repeating-linear-gradient(90deg, rgb(255 255 255 / .12) 0 1px, transparent 1px 3px);
  box-shadow: 0 1px 2px rgb(0 0 0 / .08);
  transition: transform .2s ease, box-shadow .2s ease;
}
.cover:hover, .cover:focus-visible {
  transform: translateY(-8px);
  box-shadow: 0 12px 18px -12px rgb(0 0 0 / .3);
}
@media (prefers-reduced-motion: reduce) { .cover { transition: none; } .cover:hover, .cover:focus-visible { transform: none; } }
.cover > * { position: relative; z-index: 1; }

/* os enfeites, um por livro, para a estante não ficar toda igual */
.cover::before { content: ''; position: absolute; pointer-events: none; }
.deco-moldura::before {
  inset: 9px 8px 9px 17px; border: 1px solid rgb(0 0 0 / .22); border-radius: 2px;
  box-shadow: inset 0 0 0 3px var(--capa), inset 0 0 0 4px rgb(0 0 0 / .12);
}
/* filetes duplos em cima e embaixo, de ponta a ponta */
.deco-faixas::before {
  left: 13px; right: 0; top: 9px; bottom: 6px;
  border-top: 3px double rgb(0 0 0 / .22); border-bottom: 3px double rgb(0 0 0 / .22);
}
.cover.deco-faixas { padding-top: 22px; }
.deco-etiqueta::before {
  left: 19px; right: 9px; top: 32px; height: 74px;
  background: rgb(255 255 255 / .55); border: 1px solid rgb(0 0 0 / .1); border-radius: 3px;
}
.deco-etiqueta .cover-title { padding: 0 4px; }

/* o marcador de página no livro que se está lendo */
.cover.current::after {
  content: ''; position: absolute; z-index: 2; top: -4px; right: 16px; width: 12px; height: 32px;
  background: var(--mk-ink); opacity: .75; clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%);
}

.cover-kind {
  font-family: var(--font-mono); font-size: 0.5312rem; letter-spacing: .1em; text-transform: uppercase;
  opacity: .55;
}
.cover-title {
  font-family: 'Literata', Georgia, 'Times New Roman', serif; font-size: 0.8125rem; font-weight: 600;
  line-height: 1.3; letter-spacing: 0; overflow-wrap: anywhere;
  display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden;
}
.cover-title:lang(zh) { font-family: inherit; letter-spacing: .02em; }
.cover-author {
  font-size: 0.6562rem; font-style: italic; opacity: .7;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cover-foot { margin-top: auto; display: flex; flex-direction: column; gap: 5px; }
.cover-bar { display: block; height: 2px; border-radius: 999px; background: rgb(0 0 0 / .1); overflow: hidden; }
.cover-bar > i { display: block; height: 100%; background: var(--mk-ink); border-radius: 999px; opacity: .7; }
.cover-progress { font-family: var(--font-mono); font-size: 0.5625rem; opacity: .6; }

.cover-lg { flex: 0 0 auto; --book-w: 124px; --book-h: 184px; padding: 15px 11px 12px 21px; }
.cover-lg .cover-bar { margin-top: auto; }
.cover-lg.deco-etiqueta::before { top: 28px; height: 66px; }

/* o lugar vazio no fim: colar mais um texto */
.cover-new {
  align-items: center; justify-content: center; text-align: center; gap: 6px;
  background: transparent; color: var(--fumaca);
  border: 1.5px dashed var(--nevoa); border-radius: 6px;
  box-shadow: none; font-size: 0.75rem;
}
.cover-new::before { display: none; }
.cover-new:hover, .cover-new:focus-visible { color: var(--tinta); border-color: var(--cinza); box-shadow: none; }
.cover-new .plus { font-size: 1.5rem; font-weight: 300; line-height: 1; }

@media (max-width: 640px) {
  .continue { flex-direction: column; align-items: flex-start; gap: 18px; padding: 20px; }
  .shelf {
    --book-w: 112px; --book-h: 166px; --row-gap: 30px;
    column-gap: 16px;
  }
  .cover { padding: 13px 9px 11px 19px; }
  .cover-title { font-size: 0.75rem; -webkit-line-clamp: 3; }
  .deco-etiqueta::before { top: 27px; height: 56px; }
}
</style>
