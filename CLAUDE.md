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
  apps/web         Nuxt: app/pages, app/layouts, app/stores (Pinia), app/assets/css/main.css (tokens)
  packages/shared  tipos compartilhados (usuário, sessão) e a interface LanguageAdapter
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
   tentativas, configurações. **Toda consulta filtra pelo usuário logado em um único lugar**
   (escopo no model ou serviço base), nunca espalhado pelos controllers.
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
pnpm db:up                                # PostgreSQL via Docker Compose
pnpm db:migrate
npm run dev                               # ou pnpm dev: shared (watch), API em :3333 e front em :3000, num terminal só
```

Scripts da raiz: `dev`, `test`, `lint`, `build`, `db:up`, `db:down`, `db:migrate`, `build:shared`.

## Como testar

```bash
pnpm db:up     # a API testa contra o banco prosa_test (apps/api/.env.test)
pnpm test      # shared (Vitest), api (Japa), web (Vitest), um de cada vez
pnpm lint      # tsc no shared, eslint na api, eslint + nuxt typecheck no web
```

Os testes da API rodam as migrations no banco `prosa_test` e limpam as tabelas a cada teste. Nos
testes o rate limit usa memória (`LIMITER_STORE=memory`).

## Etapas

> `docs/plano.md` ainda não existe no repositório. Quando ele for adicionado, resuma aqui as
> etapas dele (uma linha por etapa).

- **Etapa 0 (fundação)**, concluída: monorepo, Postgres, auth com convite e papéis, rate limit,
  CORS, layout e telas vazias do front, stores de sessão/idioma/tema, `LanguageAdapter` vazio,
  testes.
