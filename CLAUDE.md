# Prosa

App de estudo de idiomas (inglês e mandarim no mesmo sistema). Multiusuário:
um pequeno grupo de amigos, cada um com a própria conta, os próprios idiomas
e o próprio progresso.

O ciclo central é: **fonte → ler → marcar → card → fila do dia → tentativa**.

Referências:
- `docs/mock/prosa-ingles-mandarim.html`: protótipo com as telas, os textos e a identidade visual.
- `docs/plano.md`: plano de desenvolvimento, core primeiro (ver "Etapas" abaixo).

## Stack

- **Front** (`apps/web`): Nuxt 4 (TypeScript, SPA com `ssr: false`), Nuxt UI 4, Pinia. Deploy na Vercel.
- **Back** (`apps/api`): AdonisJS 7 (TypeScript), Lucid ORM, VineJS, auth do Adonis com
  access tokens (Bearer). Rate limit com `@adonisjs/limiter`. Deploy no Railway.
- **Banco**: PostgreSQL 18. Docker Compose em desenvolvimento, Railway em produção.
- **Testes**: Japa na API, Vitest no shared e no front.
- **Gerenciador**: pnpm com workspaces. A API exige Node 24: o `devEngines` fica em
  `apps/api/package.json` (não na raiz) e o pnpm baixa essa versão só para ela. Na raiz ele não
  existe para o `npm run dev` funcionar com o Node da máquina (o npm não sabe baixar runtime).

## Estrutura

```
prosa/
  apps/api         AdonisJS: rotas em start/routes.ts, regras em app/services
    app/services/review/   motor de revisão (código puro: FSRS + degrau)
    app/services/study/    fila do dia, criar e responder cards
    app/services/dictionary/  parsers e importador do dicionário
    app/models/mixins/owned_by_user.ts  o filtro por usuário (ver regra 2)
  apps/web         Nuxt: app/pages, app/layouts, app/stores (Pinia), app/assets/css/main.css (tokens)
  packages/shared  tipos compartilhados (usuário, sessão, dicionário, estudo) e a interface LanguageAdapter
  data/            fontes do dicionário, byte a byte como vieram, cada uma com licença e SOURCE.md
  docs/            mock e plano (não apagar)
  docker/          script de init do Postgres (cria o banco prosa_test)
```

`packages/shared` é compilado para `dist/`. Os scripts da raiz já rodam
`pnpm build:shared` antes de dev, test e lint. Se rodar um app sozinho,
compile o shared antes.

## Regras de multiusuário

1. Cadastro só com código de convite (tabela `invites`: código, criado por, usado por, usado em).
   `node ace invite:create` cria convites. O primeiro usuário vem de `node ace admin:create` e é
   `admin`. Os demais se cadastram como `member`. O cadastro nunca aceita `role`.
2. Todo dado de estudo pertence a um usuário e leva `user_id`: fontes, textos, baralhos, cards,
   tentativas, configurações. **Toda consulta filtra pelo usuário logado em um único lugar**:
   - todo model com `user_id` é composto com o mixin `ownedByUser`
     (`app/models/mixins/owned_by_user.ts`);
   - toda leitura começa por `Model.ownedBy(user)`;
   - controllers não montam query, só chamam serviços (`app/services/study`).

   O card de outro usuário não é achado e responde 404.
3. O dicionário (palavras, leituras, significados) é compartilhado entre todos e só o admin altera.
4. O que um usuário cola ou importa é privado dele. Não há compartilhamento entre usuários nesta fase.
5. Cada usuário escolhe os idiomas que estuda e o limite de palavras novas por dia, por idioma.
6. Todo teste de API que lê ou altera dado de estudo inclui o caso
   "usuário B não enxerga nem altera o dado do usuário A".
7. Login e cadastro têm rate limit (`start/limiter.ts`).

## Regras de arquitetura

1. O core não chama IA nem serviço externo. Roda e é testado só com o banco.
2. Tudo que muda por idioma fica atrás de **uma** interface, `LanguageAdapter`
   (`packages/shared/src/language`), com implementações `en` e `zh`. Ela responde: como separar o
   texto em palavras, qual é a leitura (IPA ou pinyin), como comparar uma resposta digitada e qual
   é o nível. Fora dela, **nada de `if (lang === 'zh')`**. Use `getLanguageAdapter(code)`.
   Para um idioma novo, acrescente o código em `LANGUAGE_CODES` e o adapter no registry.
3. `user_id` e `language` existem desde a primeira migration de qualquer tabela de domínio.
4. Uma fatia vertical por vez: tabela, API, tela e teste da mesma funcionalidade.
5. Chaves e segredos só em variáveis de ambiente do back. `.env` fica no `.gitignore`, e cada app
   tem um `.env.example` sem valores. (`apps/api/.env.test` entra no git porque não tem segredo.)
6. **Nada de data real dentro de regra.** "Agora" vem só do `Clock` (`app/services/clock.ts`),
   injetado pelo container. Os testes trocam por `FixedClock` com
   `app.container.swap(Clock, …)`. O dia de estudo vira à meia-noite de Brasília
   (`STUDY_TIMEZONE`, fixo para todos).
7. IA (Claude) entra só fora do core, atrás de uma interface no back. Ela nunca decide a data de
   volta nem o degrau: isso é do motor.

## Motor de revisão e fila (etapa 1)

- **Duas coisas separadas.** A **data** de volta vem do FSRS (`ts-fsrs` 6, modelo FSRS-7, sem
  fuzz). O **degrau** (1 a 6) diz qual exercício o card pede:
  1 reconhecer · 2 produção guiada · 3 transformação · 4 lacuna em contexto novo ·
  5 produção livre · 6 fala sob pressão.
- **Respostas.** As três respostas são `limpo`, `travei` e `nao_lembrei`.
  - No FSRS: Good, Hard e Again.
  - No degrau: sobe 1, mantém e desce 1. O mínimo é 1 e o máximo na revisão é 5. O 6 só sobe por
    cenário; um card no 6 continua no 6 com `limpo` e desce para 5 com `nao_lembrei`.
- **Ajuda.** Se o usuário pediu ajuda (tradução, pinyin, significado), `limpo` conta como
  `travei` para os dois. A tentativa guarda a resposta original e `help_used`, e o card soma
  `help_reveals`.
- **Motor.** `app/services/review/review_engine.ts` é puro: entra o estado do card, a resposta, a
  ajuda e o instante; sai o novo estado. Não lê banco nem relógio.
- **Fila.** `QueueService.today(user, language)` monta a fila nesta ordem:
  1. os vencidos, do mais atrasado para o menos;
  2. os novos, até o limite do dia menos os novos já começados hoje (as tentativas com
     `state_before = 0`);
  3. os cards em aprendizagem que vencem ainda hoje. É assim que o `nao_lembrei` volta na mesma
     sessão: o FSRS devolve o card em minutos.

  A revisão não tem limite. O limite de novas vem de `user_language_settings` ou, sem linha lá,
  de `LanguageAdapter.defaultNewPerDay` (20 no inglês, 8 no mandarim).
- **Exemplo.** O exemplo do card é `cards.example`, a frase de origem. Na etapa 2 ele passa a vir
  da tabela de ocorrências.
- **Endpoints** (todos com login):
  - `GET /queue?language=`;
  - `POST /cards` (`lexemeId`, `example?`);
  - `POST /cards/:id/answer` (`answer`, `typed?`, `helpUsed?`, `elapsedMs?`).
- **Transformers.** Cada `Item` aninhado tem o próprio limite de profundidade: o padrão é 1,
  contado a partir da raiz. Relação que precisa sair aninhada declara `.depth(n)` no transformer.
  Um `Item` dentro de um array comum (`.map`) não é resolvido e vaza o model cru: use um
  transformer para o item.

## Dicionário (etapa 1)

- **Tabelas.** O dicionário fica em `lexemes`, `lexeme_readings` e `glosses`, compartilhado e sem
  `user_id`. Só o admin altera, rodando os comandos de importação.
- **Carga.** `npm run db:dictionary` roda os dois comandos de importação. Eles são idempotentes:
  - os lexemas entram por upsert em (language, term, sense);
  - as leituras dos lexemas importados são substituídas;
  - os significados de uma importação só substituem os da mesma `source`.
- **Mandarim** (`dictionary:import-zh`): o arquivo é `data/zh/hsk`, com o HSK 3.0 níveis 1 a 3
  (`--max-level` muda), que dá 2.209 palavras.
  - Pinyin, nível e frequência vêm do arquivo; os significados em inglês vêm do CC-CEDICT.
  - Não viram leitura as formas que só dizem "variant of…" nem as de nome próprio, com pinyin
    maiúsculo. Assim 了 fica com `le` e `liǎo`.
- **Inglês** (`dictionary:import-en`): as fontes estão em `data/en`, com 8.652 entradas.
  - O nível CEFR vem do CEFR-J com a lista Octanove, o IPA americano do ipa-dict e a frequência
    do wordfreq.
  - Uma palavra listada em várias classes gramaticais vira uma entrada só, com o menor nível.
  - Expressões sem IPA na fonte ficam sem leitura.
- **Português.** Os significados em português ainda estão vazios.
- **Regras para `data/`.** As licenças e as citações exigidas ficam no `SOURCE.md` de cada pasta.
  Nada ali é gerado por IA. O `.gitattributes` marca `data/**` como `-text`, para o git não mexer
  no fim de linha dos arquivos.
- **Produção.** No Railway, o deploy precisa incluir a pasta `data/` para rodar a importação.

## Convenções

- Textos da interface e mensagens de erro da API em português do Brasil.
- Identidade visual: os tokens do mock (`--papel`, `--tinta`, `--nevoa`…) ficam em
  `apps/web/app/assets/css/main.css` e viram utilitários (`bg-papel`, `text-fumaca`). O Nuxt UI usa
  a escala `prosa` (ver `app.config.ts`), nunca a paleta padrão. Fontes: Manrope e JetBrains Mono.
  O tema escuro é a classe `.dark` do color mode.
- Rotas do front são protegidas por padrão (`middleware/auth.global.ts`). Uma tela pública declara
  `definePageMeta({ public: true })`.
- O front fala com a API por `useApi()`, que põe o token da sessão no header `Authorization`.
- Commits pequenos, em português, um assunto por commit.

## Como rodar

```bash
pnpm install
cp apps/api/.env.example apps/api/.env    # preencha; APP_KEY: pnpm --filter api exec node ace generate:key
cp apps/web/.env.example apps/web/.env    # NUXT_PUBLIC_API_BASE=http://localhost:3333
npm run dev    # ou pnpm dev, num terminal só: db:up (Postgres na 5433), db:migrate,
               # shared em watch, API em :3333 e front em :3000. Precisa do Docker Desktop aberto.
npm run db:dictionary   # uma vez (e quando data/ mudar): carrega o dicionário de zh e en
```

Scripts da raiz: `dev`, `test`, `lint`, `build`, `db:up`, `db:down`, `db:migrate`,
`db:dictionary`, `build:shared`.

Dentro de `apps/api`, use `node ace …` ou `pnpm …`. O `npm` ali dentro falha, porque o
`devEngines` pede o Node 24 e o npm não sabe baixá-lo.

## Como testar

```bash
pnpm test      # db:up e depois shared (Vitest), api (Japa, no banco prosa_test), web (Vitest)
pnpm lint      # tsc no shared, eslint + tsc na api, eslint + nuxt typecheck no web
```

Os testes da API rodam as migrations no banco `prosa_test` e limpam as tabelas a cada teste. Nos
testes o rate limit usa memória (`LIMITER_STORE=memory`). Os testes de unidade (motor, relógio,
parser) ficam em `tests/unit` e os que usam banco ou HTTP em `tests/functional`. Os testes de
carga usam os arquivos reais de `data/`.

## Etapas

> `docs/plano.md` ainda não existe no repositório. Quando ele for adicionado, resuma aqui as
> etapas dele (uma linha por etapa).

- **Etapa 0 (fundação)**, concluída: monorepo, Postgres, auth com convite e papéis, rate limit,
  CORS, layout e telas vazias do front, stores de sessão/idioma/tema, `LanguageAdapter` vazio,
  testes.
- **Etapa 1 (dicionário e motor de revisão)**, concluída, sem telas. Entregou:
  - o dicionário compartilhado, com a carga do HSK 1–3 e do inglês;
  - os cards, as tentativas e as configurações por idioma;
  - o motor FSRS + degrau, a fila do dia e os endpoints mínimos.
- **Etapa 2**: tabela de ocorrências, de onde passa a vir o exemplo do card.
