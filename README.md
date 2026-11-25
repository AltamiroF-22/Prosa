# Prosa

Estudo de inglês e mandarim no mesmo app, para um grupo pequeno de convidados.
Detalhes de arquitetura e regras do projeto: [CLAUDE.md](CLAUDE.md).

## Requisitos

- Node 22 ou mais novo e pnpm 12 (`corepack enable`). A API precisa de Node 24;
  o pnpm baixa e usa essa versão sozinho, só para ela.
- Docker (para o PostgreSQL de desenvolvimento)

## Subir do zero

```bash
pnpm install

# variáveis de ambiente
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
```

Preencha `apps/api/.env`:
- `APP_KEY`: gere com `pnpm --filter api exec node ace generate:key`
- `DB_USER=prosa`, `DB_PASSWORD=prosa`, `DB_DATABASE=prosa` (os valores do `docker-compose.yml`)

E em `apps/web/.env`: `NUXT_PUBLIC_API_BASE=http://localhost:3333`.

Com o Docker Desktop aberto:

```bash
npm run dev      # ou pnpm dev: API em http://localhost:3333, front em http://localhost:3000
```

O `dev` faz tudo em um terminal só: sobe o PostgreSQL (porta 5433, com o banco de
testes prosa_test), aplica as migrations e roda o shared em modo watch, a API e o front.
Cada linha sai com o nome do app na frente (`apps/api dev:`, `apps/web dev:`).
Ctrl+C derruba os três.

## Carregar o dicionário

Uma vez, com o banco no ar. Rode de novo quando algo em `data/` mudar; a carga não duplica nada.

```bash
npm run db:dictionary   # mandarim (HSK 3.0, níveis 1–3) e inglês (CEFR-J + IPA + frequência)
```

As fontes, as licenças e as citações exigidas estão em `data/*/SOURCE.md`.

## Criar o admin e um convite

```bash
cd apps/api
node ace admin:create                  # pergunta e-mail, nome e senha
node ace invite:create                 # mostra um código, ex.: K7QM-3XPA-9RTD
node ace invite:create --count=3       # vários de uma vez
```

Também dá para passar tudo por flag:
`node ace admin:create --email=voce@exemplo.com --name="Seu nome" --password=...`

Só existe um admin, criado por comando. Os demais se cadastram em `/cadastro`
com um código de convite, e cada código vale para um cadastro.

## Testes e lint

```bash
npm test         # sobe o banco se precisar
npm run lint
```
