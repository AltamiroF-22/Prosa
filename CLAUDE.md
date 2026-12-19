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
    app/services/review/   motor de revisão (código puro: FSRS)
    app/services/study/    fila do dia, notas (a frase num sentido), cards de revisão e cores
    app/services/dictionary/  parsers e importador do dicionário
    app/services/reading/  fontes, leitor (marcar, desmarcar, sentido, ajuda, progresso), baralhos e TextAnalyzer
    app/services/ai/       IA fora do core: AiProvider, Anthropic, OpenAI, a IA de cada usuário, análise de sentidos e a fila
    app/services/keys/     as chaves que cada usuário traz (BYOK), de todos os provedores
    app/services/audio/    áudio gerado (fora do core): TtsProvider, ElevenLabs, cache, BYOK e limites
    app/services/speech/   resposta falada e nota de pronúncia (fora do core): SttProvider, Scribe,
                           PronunciationProvider, Azure, BYOK e limites
    app/models/mixins/owned_by_user.ts  o filtro por usuário (ver regra 2)
    providers/language_provider.ts  liga o jieba ao LanguageAdapter do mandarim
  apps/web         Nuxt: app/pages, app/layouts, app/stores (Pinia), app/assets/css/main.css (tokens)
    app/composables/useReadingApi.ts  todas as chamadas de fontes, leitor e fila
    app/composables/useAudio.ts       todo áudio do app (gravação → servidor → navegador)
  packages/shared  tipos compartilhados (usuário, sessão, dicionário, estudo, respostas do leitor,
                   nota de pronúncia) e a interface LanguageAdapter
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
   - Palavra ou trecho que o dicionário não tem vira um **lexema do usuário**, com
     `lexemes.owner_user_id` preenchido. O dicionário compartilhado tem `owner_user_id` nulo.
   - Quais lexemas um usuário enxerga é decidido num lugar só, `Lexeme.visibleTo(user)`: os
     compartilhados mais os dele.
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
   volta: isso é do motor.

## Motor de revisão e fila

- **Uma frase, vários cards** (VUL-30). A frase marcada num sentido é a **nota** (`notes`, uma por
  card do sentido e frase). Ela vira vários **cards de revisão** (`review_cards`), um por coisa a
  treinar, cada um com o próprio FSRS:
  - `traduzir`: a frase em português, para escrever no idioma (referência: a frase de origem);
  - `mudanca`: uma mudança na frase (`change`: negativa, pergunta, passado…; a lista é
    `SENTENCE_CHANGES`, no shared). Só nascem as que cabem na frase;
  - `criar`: uma frase da pessoa com a palavra naquele sentido, sem gabarito;
  - `apresentar`: o primeiro contato com a frase (VUL-52), **sem FSRS**: ver, ouvir e copiar.
    Ver "Primeiro contato com a frase" abaixo.

  Errar a negativa faz só a negativa voltar mais cedo. Não há mais degrau.
- **Data.** Vem do FSRS (`ts-fsrs` 6, modelo FSRS-7, sem fuzz), por card de revisão.
- **Respostas.** As três respostas são `limpo`, `travei` e `nao_lembrei`: no FSRS, Good, Hard e
  Again.
- **Ajuda.** Se o usuário pediu ajuda (tradução, pinyin, significado), `limpo` conta como
  `travei`. A tentativa guarda a resposta original e `help_used`, e o card de revisão soma
  `help_reveals`.
- **Motor.** `app/services/review/review_engine.ts` é puro: entra o estado do card, a resposta, a
  ajuda e o instante; sai o novo estado. Não lê banco nem relógio. `ReviewCardService.answer`
  grava a tentativa (`attempts.review_card_id`).
- **Fila.** `QueueService.today(user, language)` monta a fila dos cards de revisão (fora as notas
  arquivadas e os cards do sentido arquivados ou sabidos), nesta ordem:
  1. os vencidos, do mais atrasado para o menos;
  2. os novos: os das notas já começadas e os das primeiras notas ainda não começadas, até o
     limite do dia menos as notas começadas hoje (`notes.started_at`). **O limite conta frases,
     não cards**;
  3. os cards em aprendizagem que vencem ainda hoje. É assim que o `nao_lembrei` volta na mesma
     sessão: o FSRS devolve o card em minutos.

  A revisão não tem limite. O limite de novas vem de `user_language_settings.new_per_day` ou, nulo
  (ou sem linha), do padrão do nível (`defaultNewPerDay`, no shared: `beginnerNewPerDay` do adapter
  no iniciante, 10 no inglês e 5 no mandarim; senão `defaultNewPerDay`, 20 e 8). Ver "Nível por
  idioma" abaixo. A nota `gerando` não entra como nova (o traduzir dela ainda não existe).
- **Cards irmãos** (VUL-32, `app/services/study/sibling_rules.ts`, puro, aplicado no fim do
  `QueueService.today`). Os cards da mesma nota são irmãos:
  - **um por dia:** de cada frase entra só o primeiro card da fila; a frase que teve card
    respondido hoje (`last_review` no dia de estudo) não mostra outro irmão. A exceção é o próprio
    card respondido hoje que voltou (o `nao_lembrei`);
  - **liberados aos poucos:** a frase começa com o traduzir e a primeira mudança (por `position`);
    cada mudança seguinte se libera quando todas as de antes estão firmes (em revisão, estabilidade
    ≥ `FIRM_STABILITY_DAYS`, a mesma do `alvo`); o criar, com todas firmes. Sozinho na nota
    (`sem_ia`), o criar já vale. Card que já saiu de novo nunca volta a ficar preso;
  - **o primeiro contato antes de tudo:** com o `apresentar` novo na nota, só ele sai.
- **Card do sentido sem frase não revisa.** Marcar sem sentido (card "a definir") não põe nada na
  fila: a nota nasce quando a ocorrência ganha o sentido.
- **Endpoints** (todos com login):
  - `GET /review?language=` (ver "Revisão");
  - `POST /cards` (`lexemeId`, `senseId?`, `example?`): com sentido e exemplo, nasce também a
    nota;
  - `POST /review/cards/:id/answer` (`answer`, `typed?`, `helpUsed?`, `hintsUsed?`, `elapsedMs?`, `suggestedAnswer?`), com o id do
    card de revisão;
  - `POST /review/cards/:id/copy` (`typed`, `spoken?`, `elapsedMs?`): o primeiro contato (VUL-52).
- **Transformers.** Cada `Item` aninhado tem o próprio limite de profundidade: o padrão é 1,
  contado a partir da raiz. Relação que precisa sair aninhada declara `.depth(n)` no transformer.
  Um `Item` dentro de um array comum (`.map`) não é resolvido e vaza o model cru: use um
  transformer para o item.
- **`serialize`.** Ele embrulha em `{ data }` objetos e Items, mas devolve um array comum **cru**.
  Para uma lista simples, o controller devolve `{ data: lista }` à mão.
- **Bodyparser.** O `trimWhitespaces` está desligado em `config/bodyparser.ts`. O padrão do
  Adonis 7 corta as pontas de todo texto que chega, e o texto colado precisa chegar intacto. Quem
  precisa de trim pede no validator (`vine.string().trim()`).

## Revisão (etapa 3)

- **A fila na tela.** `GET /review?language=` (`ReviewService`, `ReviewQueueView`) é a fila do
  `QueueService` com o que cada card precisa: o tipo e a mudança, o enunciado (`exercise`:
  `instruction`, `prompt`, `reference`), o card do sentido (`senseCardId`, onde se pede a ajuda),
  a frase da nota com a posição da palavra, o sentido, a leitura, o baralho e os intervalos de
  cada resposta, em minutos (`preview` do motor, que só calcula).
- **Tudo é produção escrita: nada de só reconhecer nem de completar lacuna** (pedido do dono do
  produto: o aprendizado vem do esforço de montar a frase). Copiar a frase vendo e repeti-la em voz
  alta contam como **produção com apoio** (decisão da VUL-52, só no primeiro contato).
- **Os cards nascem com o enunciado; montar a fila não chama a IA** (só a correção, abaixo). Quando a nota nasce
  (`NoteService.ensure`, ao pôr a ocorrência no sentido), ela vem com o card `criar` e o status
  `gerando` (ou `sem_ia`, sem chave nenhuma). A `CardQueue` (como a fila da análise: dentro do
  processo, 1,5 s para juntar, retomada no boot pelo `analysis_provider`, desligada nos testes)
  chama `CardGenerationService.generatePending`: até 5 notas por chamada, com as mesmas chaves e
  limites da análise de sentidos (`ai_calls.purpose = 'cards'`).
  - A IA recebe a palavra como está na frase, o sentido, a frase e as mudanças do idioma
    (`adapter.sentenceChanges`; o mandarim ainda não tem nenhuma, ver VUL-27) e devolve a
    tradução da frase e uma referência por mudança que cabe, com a forma da palavra nela
    (`term_in_reference`: "went" para "go").
  - O servidor confere (`card_generation.ts`, puro): a tradução existe e não é a frase; cada
    mudança foi pedida, não se repete, muda a frase, contém a palavra (na forma dita), a pergunta
    termina em "?" e as mudanças que pedem detalhe (`outro_sujeito`, `discurso_indireto`) o têm.
    Mudança recusada só fica de fora. Tradução recusada: mais uma vez; depois a nota fica
    `sem_ia`, só com o criar.
  - O enunciado é do servidor (`sentence_changes.ts`): "Traduza para o inglês", "Passe para a
    negativa", "Troque o sujeito por “she”". A IA nunca decide data.
- **Ciclo da nota.** A mesma frase no mesmo sentido, em outro texto, é a mesma nota. Desmarcar
  (ou "não é esse") solta a nota (`NoteService.release`): passa para outra marca da mesma frase;
  sem outra, é arquivada se já teve revisão, ou apagada.
- **Conferir e corrigir** (`POST /review/cards/:id/correction`, `typed`;
  `ReviewCorrectionService`, `review_correction.ts`). Ao conferir, a resposta é corrigida:
  - igual à referência por `exactAnswer` (no shared: só tira os espaços das pontas, junta os
    repetidos e ignora maiúsculas), volta `exact` **sem chamar a IA** (o front nem pede);
  - qualquer outra diferença (até um ponto final) e todo `criar` vão para a IA, que devolve
    `correct`, a resposta da pessoa corrigida com o mínimo de mudanças (`corrected`, nunca a
    referência no lugar) e a explicação em português. Errada sem explicação não serve (mais uma
    vez; depois 503). Mesmas chaves e limites da análise, `ai_calls.purpose = 'correcao'`;
  - a IA devolve cada erro à parte (`mistakes`: `wrong`, `right`, `why`; um `wrong` que não está
    na resposta sai) e uma dica opcional (`tip`). Na tela as caixas ficam no fundo do papel e só
    o trecho ganha cor: vermelho pastel (`--mk-erro`, riscado) no que estava errado em "Você
    escreveu" e verde (`--mk-verde`) no que entrou na "Correção", pelo `utils/answerDiff.ts`
    (`Intl.Segmenter` no locale do adapter; maiúsculas e ’ não contam). A borda diz se acertou ou
    errou. Embaixo, a lista dos erros (errado → certo, motivo), a referência e os "Ouvir" numa
    linha. Nunca use a classe `fixed` num componente: é o `position: fixed` do Tailwind;
  - a correção só aponta: não grava tentativa, não conta como ajuda e não muda a data. Quem diz
    se saiu limpo é a pessoa. Sem IA, 429/503 (`TranslationUnavailable`) e a tela só avisa;
  - **a sugestão** (VUL-37): a correção traz `suggested`, a resposta que ela sugere
    (`suggested_answer` da IA; igual à referência, `limpo` sem IA). O servidor a põe de acordo
    com o veredito (`consistentSuggestion`, no shared): certa nunca é `nao_lembrei`, errada
    nunca é `limpo` (vira `travei`). Na tela, o botão sugerido fica em destaque e Enter
    confirma; com ajuda, `limpo` aparece como `travei` (`suggestionWithHelp`). A tentativa
    guarda a sugerida em `attempts.suggested_answer` (mandada pelo front em `suggestedAnswer`,
    só registro) ao lado da escolhida; a data vem só da escolhida.
- **Dicas aos poucos** (VUL-36, `review_hints.ts`, puro). Travou: "Pedir dica" dá uma de cada vez
  (`exercise.hints`, na fila), e depois da última vira "Ver a resposta" (= conferir). Na ordem:
  `gramatica` (a pista, "o passado de go é irregular", escrita pela IA junto com a referência e
  guardada em `review_cards.grammar_hint`), `comeco` (a primeira palavra e a primeira letra da
  seguinte, "I w…") e `palavra` (a palavra como entra na resposta, quando estava escondida: no
  traduzir, ou flexionada numa mudança, de `review_cards.term_in_reference`; sai se o começo já a
  mostrou). O começo e a palavra saem da referência na hora: sem IA, valem mesmo nos cards
  antigos. O criar (sem gabarito) não tem dica. O servidor tira a pista que traz a resposta
  inteira ou a palavra escondida (`checkHint`, só palavra inteira). Pedir dica não chama a IA
  nem o servidor. **Toda dica conta igual** como ajuda (decisão da VUL-36): a resposta manda
  `hintsUsed` (0 a 3), o servidor liga o `helpUsed` e a tentativa guarda `attempts.hints_used`.
  O rodapé do card mostra quantas a pessoa pediu.
- **Front** (`pages/revisao.vue`): o rótulo do card (`reviewCardLabel`: traduzir, negativa,
  criar…), o enunciado e o campo de resposta (o sentido não aparece no topo); Enter confere (depois, confirma a sugestão), 1/2/3 respondem. Com ajuda (dica ou tradução), "saiu limpo" fica bloqueado; nada digitado, só "não lembrei" vale (é o sugerido). A ajuda
  conta no card do sentido e manda `helpUsed`. Antes de conferir não há "Pedir IPA/pinyin" (a
  leitura aparece depois de virar). O "Pedir tradução" é `POST /review/cards/:id/translation` (`ReviewTranslationService`,
  `ReviewTranslationView`): a palavra no sentido da frase (a tradução da palavra do leitor, com
  o mesmo cache) e a frase em português (`notes.translation_pt`, sem IA; fora no traduzir, em
  que ela é o enunciado). Nunca a tradução da definição do sentido. "Ouvir na vida
  real" abre `adapter.realLifeUrl` (YouGlish).
  - **Responder falando** (VUL-38, ver "Resposta falada" abaixo): "Falar" (ou segurar o espaço,
    fora de um botão e com o campo vazio) grava; o que o app entendeu vai para o campo, como se
    fosse escrito, e daí em diante é igual (Enter confere, a correção, a resposta). Editar o
    texto vira resposta escrita. Depois de conferir, "Ouvir você e a certa" toca a gravação e
    logo depois a correção (ou a referência).
  - **A voz** (VUL-34): cada frase no idioma tem "Ouvir" e "devagar" (`ListenPair.vue`, o
    `slow` do `useAudio`). Antes de conferir, só o que não entrega a resposta: a frase a mudar
    (o enunciado do traduzir é em português, e o do criar mistura o sentido em português) e a
    palavra, fora do traduzir. Depois: a correção (na resposta errada), a referência e a frase
    de origem (quando é outra). Trocar de card para o som. A frase sai pelo
    `useAudio().playTimed` (`GET /audio/timed`), com o tempo de cada palavra, e a palavra falada
    fica em roxo pastel na frase que está na tela (`SpokenLine.vue`, o mesmo `useSpokenWord` do
    leitor), sem tirar o negrito da palavra nem o verde da correção.
  - O pedido do card fica no topo com a palavra-chave no marca-texto (a cor diz o tipo:
    traduzir azul, mudança lilás, criar verde-água). Nas mudanças, um "?" no fim abre o guia
    dela: o que é em português, como se faz no idioma e um exemplo
    (`adapter.changeGuides`, escrito à mão; no inglês, `language/en_change_guides.ts`). Toda
    mudança de `adapter.sentenceChanges` precisa do guia (teste no shared).

## Primeiro contato com a frase (VUL-52)

Andaime `primeiro_contato` (ligado no iniciante, desligado no avançado e no intermediário). Antes
do primeiro traduzir, a frase nova aparece inteira, sem pedir nada que a pessoa ainda não sabe.

- **Um card a mais, sem FSRS.** Toda nota nasce com o `apresentar` (`NoteService.ensure`,
  `position` -1, `prompt` e `reference` = a frase); a migration 038 deu um às notas não começadas.
  Quem decide se ele aparece é a fila: só com o andaime ligado **agora** e com a nota sem
  `started_at`. Fora disso, ele some da fila e dos irmãos (não prende ninguém). Ligar o andaime
  depois não o traz para a frase que já começou.
- **Na fila:** `ReviewItem.translation` traz a frase em português (`notes.translation_pt`) só nele;
  nos outros cards ela é enunciado ou ajuda pedida. `ReviewItem.words` traz as palavras da frase
  (`ReviewService.sentenceWords`: o `TextAnalyzer.tokenize`, como no leitor, porque o jieba só roda no
  servidor), cada uma com a leitura principal do dicionário (a palavra do card, com a da marca; sem a
  palavra no dicionário, no mandarim, a de cada caractere). Sem dicas (`reviewHints` devolve vazio). O
  baralho não o conta como card de revisão.
- **A régua é rígida** (pedido do dono do produto: "o Prosa não é para medíocres"). Não há
  "seguir assim":
  - escrita ou falada, a cópia tem que bater com a frase (`adapter.matchesAnswer`: só ignora
    maiúsculas, pontuação e espaços). O servidor confere de novo e recusa com 422 (`typed`, `matches`);
  - falada, com nota de pronúncia (Azure, ver VUL-40), **todas as palavras têm que sair `bem`**
    (`pronouncedWell`, no shared): "mais ou menos" não passa. A tela mostra a nota (`PronunciationLine`,
    com ouvir a certa, ouvir você e treinar a palavra) e só segue quando passa. A nota é conferida na
    tela (ela não fica guardada). Sem Azure, ou se a nota não vem, vale só o que o app entendeu.
- **A leitura é ajuda** (pedido do dono do produto: largar o pinyin o quanto antes). Escondida até
  "Mostrar pinyin" (ou IPA); aí aparece sobre cada palavra (`<ruby>`), e a cópia manda `helpUsed`
  (`attempts.help_used` e `review_cards.help_reveals`). Não muda data (não há FSRS aqui).
- **Copiar** (`POST /review/cards/:id/copy` → 204, `ReviewCardService.copy`): sem IA. Grava a tentativa
  (`limpo`; `spoken` na fala; `helpUsed` se pediu a leitura), põe o card em `state` 2 com `last_review` agora (nunca volta: a fila
  só passa o `apresentar` de nota não começada) e marca `notes.started_at`: **o limite de novas conta
  o primeiro contato**. Repetir não muda nada. O `answer` recusa o `apresentar` (422), e o `copy`
  recusa os outros.
- **O traduzir vem no dia seguinte** (decisão da VUL-52): é a regra de "um card por frase por dia"
  dos irmãos, pelo `last_review` de hoje.
- **Front** (`FirstContactCard.vue`, dentro da `revisao.vue`): a frase com a palavra em destaque, cada
  palavra um botão (tocar ouve só ela, pelo `playWord`; não é ajuda), a tradução (sem ela, a
  definição do sentido), "Mostrar pinyin", "Ouvir" e "devagar" da frase e da palavra do card, e o campo "Copie a frase" (ou "Falar", como na resposta falada). Enter manda; nada
  escrito não segue. Não bateu: mostra a diferença (`answerDiff`) até a pessoa corrigir (ou falar de
  novo). Falada: "Como você disse" e o veredito (`spokenVerdict` na `revisao.vue`).
- **Testes:** `review_api.spec.ts` (grupo "o primeiro contato", com A e B), `sibling_rules.spec.ts`; no
  shared, `pronunciation.spec.ts`; no front, `revisao.spec.ts`.

## Nível por idioma e andaimes (VUL-44)

Projeto "Modo iniciante": o app dá apoio (andaimes) a quem está começando, e o apoio cai
conforme a pessoa avança.

- **Nível.** Cada idioma do usuário tem o seu (`user_language_settings.level`): `iniciante`,
  `intermediario` ou `avancado` (`LANGUAGE_LEVELS`, em `packages/shared/src/level.ts`). Nulo: a
  pessoa ainda não respondeu, e valem os padrões de `UNSET_LEVEL` (intermediário).
- **A pergunta da primeira vez** (`LevelQuestion.vue`, no layout): com o idioma ativo sem nível,
  "Quanto você já sabe de …?" (nada / um pouco / leio textos simples / leio bem, `LEVEL_OF_ANSWER`).
  "Depois" só adia até a página abrir de novo.
- **Andaimes** (`SCAFFOLDS`): `leitura_no_texto` (VUL-46), `significado_ao_tocar` (VUL-47),
  `traducao_da_frase` (VUL-48, ver "Tradução embaixo de cada frase"), `primeiro_contato` (VUL-52), `resposta_na_leitura` (VUL-53),
  `frase_curta` (VUL-54), `pecas` (VUL-55) e `palavras_em_cores` (VUL-58). Quais valem no idioma
  diz `adapter.scaffolds` (o inglês não tem os dois da leitura nem as palavras em cores). O padrão:
  o iniciante tem todos; o intermediário, a leitura sobre o texto e o significado ao tocar; o
  avançado, nenhum.
- **Palavras em cores** (VUL-58, `useWordColors`): no mandarim, a cor do texto do leitor alterna
  palavra sim, palavra não (a classe `alt` do `ReaderProse`, contando através da pontuação), entre
  a `--tinta` e a `--tinta-alt` (azul acinzentado, claro e escuro). O pinyin acompanha a cor. A
  regra fica num `:where(.book.cores)`, fraca: as marcas e a fala ganham dela. Só cor: a página não
  muda. Liga no "Aa" (`ReaderSettings.vue`) e em Configurações.
- **À mão.** Cada andaime se liga e desliga em Configurações (`LanguageLevel.vue`), e o limite de
  novas também. `user_language_settings.scaffolds` (jsonb) guarda só o que difere do padrão do
  nível (`normalizeScaffoldChoices`); `new_per_day` nulo é o padrão do nível. **Trocar o nível
  volta os andaimes ao padrão dele**; o limite escolhido fica.
- **Um lugar só.** A regra de "está ligado?" é `activeScaffolds` (shared). No front, toda tela
  pergunta pelo `useScaffolds(language?)` (`isOn('pecas')`, `level`), que lê o store
  `languageSettings` (um pedido por idioma, esquecido quando o usuário muda). Enquanto não carregou,
  todo andaime fica desligado. No back, `LanguageSettingsService` (`app/services/study`).
- **Endpoints** (com login): `GET /language-settings?language=` (`LanguageSettingsView`) e
  `PATCH /language-settings/:language` (`level?`, `newPerDay?` (nulo: o padrão),
  `scaffolds?` (por andaime: `true`, `false` ou nulo, que volta ao padrão)).
- **Testes:** `tests/functional/language_settings_api.spec.ts`; no front, `test/fakes/languageSettings.ts`
  é a API em memória (com as regras do shared) para trocar o `useLanguageSettingsApi`.

## Tradução embaixo de cada frase (VUL-48)

A leitura "com apoio": embaixo de cada frase do leitor, a tradução em português, menor e apagada.

- **Andaime** `traducao_da_frase` (`useSentenceTranslation`): liga no "Aa" e em Configurações. A
  tradução fica escondida até tocar em "ver tradução" (ou T na palavra); "Sempre à mostra" no "Aa" é
  `useReaderSettings().translationAlways` (neste navegador). Escondida, guarda o lugar
  (`visibility: hidden`): mostrar não muda a página.
- **As frases saem do servidor** (`textSentences`, no shared: o mesmo corte do `sentenceAround`, então
  a chave do cache bate com a da tradução da frase do menu). Frase sem letra nem número fica de fora.
- **API** (`ReaderTranslationService`): `GET /texts/:id/sentence-translations` (todas as frases, com o
  que já está traduzido, sem IA) e `POST` (`charStart`, `charEnd`): traduz as que faltam no trecho
  numa chamada só (até `MAX_BATCH_SENTENCES` 30 e `MAX_BATCH_CHARS` 4.000; `more` diz que sobrou).
  Mesmo cache (`reader_translations`, `scope = 'frase'`), mesmas chaves e limites,
  `ai_calls.purpose = 'traducao_frases'` com `items` = frases. Item da IA com id não pedido, repetido
  ou vazio sai (a frase fica sem tradução); nenhum que preste: mais uma vez.
- **Só a página aberta e a seguinte**: o `ReaderProse` avisa (`visible`) o trecho dessas duas duplas;
  o leitor pede cada frase uma vez por abertura. A tradução chegando muda a página (o livro remede e
  mantém a âncora) e pode pedir mais.
- **No livro**: a tradução é um bloco depois do token em que a frase termina; o espaço até a próxima
  frase sai e, das quebras de linha, uma (o parágrafo continua separado). `break-before: avoid` evita
  a tradução no topo da coluna seguinte, longe da frase.
- **Sem IA**: avisa uma vez e mostra só o que já havia traduzido. **Não conta como ajuda.**
- **Testes:** `reader_translation_api.spec.ts` (grupo "a tradução embaixo de cada frase", com A e B);
  no front, `reading_flow.spec.ts`.

## Dificuldade do texto (VUL-49)

Cada texto tem uma dificuldade **para a pessoa**: a % de palavras que ela ainda não conhece e o nível
delas no dicionário. É o contrário da cobertura (lá conta o que ela domina).

- **Conta** (`textDifficulty`, `isAssumedKnown`, em `packages/shared/src/difficulty.ts`, puro): cada palavra
  com repetição. É conhecida a que tem card não arquivado dela (a palavra ou a forma de base, em
  qualquer sentido e estado), a que está numa marca "já sei" do texto e a comum do nível declarado
  (`adapter.assumedKnownLevel`: iniciante HSK 1 / A1, intermediário HSK 3 / B1, avançado HSK 5 / C1; sem
  nível, o intermediário). O resto é nova. Faixas: `facil` até 2% novas, `no_ponto` até 10%
  (`IDEAL_NEW_PERCENT`), `dificil` acima. O nível do texto é o menor que cobre 90% das palavras com nível.
- **Níveis no adapter:** `wordLevels` (como o dicionário guarda em `lexemes.level`) e `levelLabel`
  ("HSK 7–9"). O antigo `level(word)` saiu.
- **Formas de base** (`adapter.baseForms`; no inglês, `language/en_base_forms.ts`): o CEFR-J tem "cat" e
  "go", não "cats" e "went". Regras de sufixo e uma lista de irregulares geram candidatas; vale a que o
  dicionário tiver. **Só para a dificuldade**: não é lematização, e o marcar não usa.
- **Servidor** (`TextAnalyzer`: `Analysis.words` e `difficulty()`; `SourceService`): calculada na hora,
  nunca guardada (muda com os cards e com o nível). `SourceSummary.difficulty` no `GET` e no
  `POST /sources`; `POST /sources/difficulty` (`language`, `body`) dá o aviso antes de salvar, sem gravar.
- **Front:** na estante, o selo em cada cartão (azul fácil, verde no ponto, pêssego difícil) e
  "92% conhecidas · A2"; entre os não começados, os no ponto primeiro. Em Fontes, 600 ms depois de
  parar de colar, o aviso (`utils/textDifficulty.ts`); o texto salva do mesmo jeito.
- **Testes:** `text_difficulty_api.spec.ts` (com A e B); no shared, `difficulty.spec.ts`; no front,
  `reading_flow.spec.ts`.

## Texto no meu nível, escrito pela IA (VUL-50)

Quem ainda não tem o que colar pede um texto: "Escrever um texto para mim" (`pages/escrever.vue`), no
"+" da estante, na estante vazia e em Fontes. A pessoa escolhe o tema (`TEXT_TOPICS`, ou `surpresa`) e o
tamanho (`curto` ~40 palavras, `medio` ~100, `TEXT_LENGTH_WORDS`); o nível vem de Configurações.

- **`POST /sources/write`** (`language`, `topic`, `length`; rate limit `throttleTextWriting`, 6 por
  minuto) → 201 com o `SourceSummary`. O texto vira uma fonte comum pelo mesmo `SourceService.create`
  do colar (tipo `texto`, com o baralho), com `sources.origin = 'ia'` (`colado` no resto). Na estante, o
  cartão diz "escrito pela IA".
- **O pedido** (`TextWritingService`, `app/services/ai/text_writing*.ts`): o nível da pessoa, o nível do
  dicionário que ela conhece (`adapter.assumedKnownLevel`, o mesmo da dificuldade: HSK 1 / A1 no
  iniciante), o vocabulário até esse nível quando cabe (`MAX_VOCABULARY_IN_PROMPT`, 1.500: o iniciante
  recebe a lista inteira), as palavras que ela estuda (cards não arquivados, até 80), os títulos dos
  textos que a IA já escreveu para ela (no "surpresa", para não repetir) e o estilo das frases por nível.
- **A conferência do servidor** (`checkWriting`, puro): o tamanho (de metade ao dobro) e as palavras
  novas para a pessoa, pela mesma regra da dificuldade (VUL-49), até `WRITING_MAX_NEW_PERCENT` (10%, o
  "no ponto"). Fora disso, pede mais uma vez com as palavras a trocar (`replace_words`, de
  `TextAnalyzer.newTerms`); na segunda, desiste com 503 e não salva nada.
- Mesmas chaves e limites da análise (`AiKeyService.keys`), `ai_calls.purpose = 'texto'` (a resposta
  fora do nível fica `invalida`). Sem IA, 429/503 com o corpo do `TranslationUnavailable`
  (`TextWritingUnavailableException`); a tela mostra o motivo e oferece colar.
- **O texto do dia (VUL-29)** usa o mesmo serviço: `write` aceita `focusWords` (vão em `must_use`) no
  lugar do tema.
- Ainda não há o primeiro texto pronto no cadastro do idioma.
- **Testes:** `text_writing_api.spec.ts` (com A e B e um sem trocar o container), `tests/unit/text_writing.spec.ts`;
  o `FakeAiProvider` responde `write_text` (`write`, `writeCalls`). No front, `reading_flow.spec.ts`.

## Primeiros passos (VUL-51)

Dicas curtas na própria tela, uma de cada vez, **uma vez só por pessoa** (guardadas no servidor, valem
em qualquer aparelho). A lista é `TIPS` (`packages/shared/src/tips.ts`): `tocar_palavra`, `marcar` e
`primeira_marca`.

- **No leitor** (`ReaderTip.vue`, por cima do livro, sem mudar a página): primeiro "toque numa palavra
  para ouvir" (com "e ver o significado" quando o andaime `significado_ao_tocar` está ligado); depois
  "segure o dedo ou clique com o botão direito"; e, depois da primeira marca para estudar, "a frase vai
  virar exercício na Revisão" (com "Ver a Revisão"). Fazer o que a dica diz a dá por vista (tocar numa
  palavra; marcar dispensa as duas primeiras). "Entendi" dispensa a dica; "Pular as dicas", todas. Nada
  aparece no shadowing.
- **Store** `tips` (`useTipsApi`): carrega uma vez e esquece ao trocar de usuário. Enquanto não carregou
  (ou se a API falhou), toda dica conta como vista: melhor não mostrar do que mostrar de novo.
- **API** (`TipService`, tabela `user_tips`, uma linha por usuário e dica, `seen_at` do `Clock`; sem
  `language`, porque a dica é da pessoa): `GET /tips` (`TipsView`: `seen`) e `POST /tips/seen` (`tips`).
  Repetir não muda nada.
- **Revisão vazia:** explica que os exercícios nascem do que se marca no leitor e leva a ele.
- **Testes:** `tips_api.spec.ts` (com A e B); no front, `reading_flow.spec.ts` (o `useTipsApi` é trocado;
  os outros testes partem de quem já viu todas) e `revisao.spec.ts`.

## Pinyin sobre o texto (VUL-46)

O pinyin aparece pequeno sobre cada caractere (`<ruby>` no `ReaderProse`) e some, um caractere de
cada vez, conforme a pessoa aprende (喜 sem, 欢 com).

- **Por caractere, no adapter.** `adapter.readingByCharacter` (só o mandarim) e
  `adapter.splitReading(term, reading)`: o pinyin do dicionário dividido em sílabas, uma por caractere
  (`language/pinyin.ts`; com espaço ou junto, `r` no 儿 da erização). Não divide: null. O tom neutro e o
  sandhi do 一/不 ficam como o dicionário escreve.
- **Caractere sabido** (`character_reading.ts`, no shared, puro): aparece numa palavra com card (não
  arquivado) cuja tradução está firme (o `alvo`) ou com o sentido sabido, **na leitura daquela palavra**
  (a do sentido; sem sentido, a do dicionário, se só tem uma). `KNOWN_CHARACTER_MIN_WORDS` (1) afina.
  No texto, um caractere se esconde só se a pessoa o sabe em todas as leituras possíveis da palavra:
  numa marca, a do sentido marcado; sem marca, todas as do lexema (行 sem marca mostra). Palavra que o
  dicionário não tem fica com a leitura de cada caractere sozinho, sem esconder.
- **API.** `GET /texts/:id` traz `chars` em cada palavra (`CharReading`: `char`, `reading`, `hidden`),
  calculado na hora pelo `CharacterReadingService` (`app/services/reading`). Fora do mandarim, `chars`
  não vem.
- **Sinal de dúvida.** Tocar numa palavra com caractere escondido mostra o pinyin dela e manda
  `POST /reading-doubts` (`language`, `characters`: `character`, `reading`). O caractere volta a ter
  pinyin por `READING_DOUBT_DAYS` (7) ou até a próxima revisão boa (`limpo` sem ajuda) de uma palavra
  com ele (`ReadingDoubtService`, tabela `reading_doubts`, `until` e `created_at` do `Clock`). Ver o
  pinyin no leitor nunca conta como ajuda nem muda a data.
- **Opções do "Aa"** (`useReadingOverText`): `novos` ("Só o novo"), `sempre` e `nunca`. Ligar e
  desligar é o andaime `leitura_no_texto` (nunca = desligado); o `sempre` fica em
  `useReaderSettings` (`readingAlways`, neste navegador).
- **"Mostrar pinyin"** na barra do livro: segurar mostra o de tudo enquanto segura; clicar (ou P) liga e
  desliga.
- **Página.** O pinyin escondido fica com `visibility: hidden` (guarda o lugar): a página não muda quando
  um caractere perde o pinyin. Ligar ou desligar o pinyin remede o livro e mantém a palavra âncora.
- **Testes:** `tests/functional/character_reading_api.spec.ts` (inclui A e B); no shared,
  `tests/character_reading.spec.ts`; no front, `test/nuxt/reading_over_text.spec.ts`.

## Fontes e leitor (etapa 2)

- **Colar** (ou pedir um texto à IA, ver VUL-50 acima). O usuário cola o título, o idioma, o tipo (`texto`, `conversa` ou
  `legenda`), o link opcional, o autor opcional e o texto. `POST /sources` cria de uma vez:
  - a `source`;
  - o `text`, com o corpo **exatamente como veio**, sem reescrever, aparar nem corrigir;
  - o `deck` daquele texto, um por texto. Os cards entram no baralho pelas ocorrências.
- **Separar em palavras é do `LanguageAdapter`** (`tokenize`). Cada token guarda `start`/`end` no
  texto original, e os tokens juntos cobrem o texto inteiro.
  - **Inglês:** palavras com contrações (don't, it’s) e hífen. `normalize` põe em minúsculas e
    troca o ’ por '. Ainda não há lematização: "running" e "run" são entradas diferentes.
  - **Mandarim:** o `@node-rs/jieba` (`hmm=false`) roda só no servidor, registrado em
    `providers/language_provider.ts` por `setChineseSegmenter`. No navegador o mandarim nunca é
    tokenizado.
  - **Tokens calculados na hora, não guardados.** O texto não muda, mas o dicionário (inclusive
    os lexemas do usuário) e o estado dos cards mudam o tempo todo. As marcas não dependem dos
    tokens: cada ocorrência guarda `char_start` e `char_end`.
- **O dicionário ganha da segmentação** (`TextAnalyzer`, quando `adapter.mergesWithDictionary`).
  Há dois ajustes:
  - um token que o dicionário não tem, mas que se decompõe inteiro em palavras dele, é quebrado:
    北京大学 vira 北京 + 大学;
  - tokens vizinhos que formam uma palavra do dicionário viram um só, com até 4 tokens e 6
    caracteres: 不 + 知道 vira 不知道.

  A leitura (pinyin ou IPA) vem sempre do dicionário, nunca do segmentador.
- **Marcar** (`POST /texts/:id/marks`, com `charStart` e `charEnd`).
  - **O termo:** o servidor recorta o termo do texto original e ajusta às bordas das palavras.
    Uma palavra vira lexema do tipo `word`; várias viram `phrase`.
  - **O lexema:** vem de `Lexeme.visibleTo`. Se não existir, nasce um lexema do usuário.
  - **O card:** a ocorrência entra no card "a definir" da palavra, e a análise do sentido a põe
    no card do sentido (ver "Leitura por contexto" abaixo).
  - **A ocorrência:** guarda a frase de origem (`sentenceAround`, com `Intl.Segmenter` no locale
    do adapter) e a posição no texto. Marcar o mesmo lugar de novo não duplica.
  - **Resultado:** o mesmo SENTIDO em dois textos dá um card e duas ocorrências; outro sentido
    da mesma palavra é outro card.
- **Ajuda sob pedido.** O painel da marca (`MarkView`) **não traz** a leitura nem a tradução, só
  diz se elas existem.
  - Elas chegam por `POST /cards/:id/reveal` (`reading` ou `translation`), e cada pedido soma 1
    em `cards.help_reveals`.
  - A definição no próprio idioma do lexema (inglês explicado em inglês) aparece direto. A
    tradução (zh→en, en→pt) é pedida.
  - O IPA também fica escondido até o pedido.
- **Cores no texto**, por `wordState` do card do sentido marcado NESTE texto, a partir dos cards
  das frases dele (`card_progress.ts`, `progressOf`):
  - `trava`: os lapses dos cards das frases somam 2 ou mais;
  - `alvo`: a tradução está firme: o card `traduzir` de alguma frase está em revisão com
    estabilidade de pelo menos 7 dias (`FIRM_STABILITY_DAYS`);
  - `user`: tem card;
  - `sabida`: o sentido está sabido ("já sei", ver abaixo).

  As cores (`main.css`): amarelo `--mk-user` (marcada), rosa `--mk-alvo` (alvo), pêssego
  `--mk-trava` (travou), azul `--mk-sabida` (já sei, sem sublinhado) e roxo `--mk-fala` (a
  palavra sendo lida ou ouvida). O verde pastel (`--mk-verde`) fica guardado para outro cenário:
  não use nas marcas nem na fala. As cores do leitor mudaram em relação ao mock.

  Não existe "dominada" por palavra: o domínio é do sentido. Uma palavra sem marca neste texto,
  mas com card (ativo, estudado ou sabido) de algum sentido, ganha o estado `estudada`: só um
  sublinhado leve e neutro, com a dica "você já estudou (ou já sabe) um sentido desta palavra".
  Ela **nunca** aparece como sabida sem marca: o app não sabe em que sentido ela foi usada ali.

  Nos textos em mandarim, o pinyin vai sobre cada caractere, menos nos sabidos (ver "Pinyin sobre o
  texto" abaixo). Sem ele (a opção "nunca", o padrão do avançado), só os caracteres aparecem.
- **Cobertura aproximada.** É a % das palavras do texto, contando repetições, que estão numa
  marca deste texto com o sentido sabido, ou cuja palavra tem algum card em estudo (não sabido)
  com a tradução firme (o `alvo`). É aproximada porque uma palavra sem marca não diz em que
  sentido foi usada; por isso o "já sei" só conta onde está marcado. É calculada ao salvar e
  recalculada ao abrir o texto no leitor.
- **Progresso.** `PATCH /texts/:id/progress` registra até onde a pessoa leu, e o valor só aumenta.
- **Endpoints** (todos com login, filtrados pelo usuário):
  - `GET /sources?language=` e `POST /sources`;
  - `GET /texts/:id`, `POST /texts/:id/marks`, `PATCH /texts/:id/progress`,
    `GET /texts/:id/definition`, `POST /texts/:id/word-translation` e
    `POST /texts/:id/translation`;
  - `POST /cards/:id/reveal`.

  Os formatos de resposta (`SourceSummary`, `TextView`, `MarkView`, `RevealResult`) ficam em
  `packages/shared/src/reading.ts`.
- **Front.**
  - `pages/fontes.vue`: só o formulário de colar (fora do menu; entra pelo "+" da estante do leitor).
  - `pages/leitor.vue` sem `texto` é a **estante** (VUL-24, `ReaderShelf.vue`): o último lido em
    destaque ("Continuar lendo") e um cartão por texto do idioma ativo (os começados primeiro, com o
    começo do texto: `SourceSummary.excerpt`, cortado pelo `textExcerpt` do shared), com
    o filtro Lendo / Para ler / Lidos e um cartão vazio que leva a Fontes. "Leitor" no menu sempre abre a estante; "← Estante" no leitor volta para ela.
  - `pages/leitor.vue?texto=ID`: o texto como **livro aberto**, sem rolar, e a barra de leitura.
    - **Páginas.** O texto corre em colunas CSS de altura fixa (`column-fill: auto`), numa caixa
      com `overflow: clip`; virar a página é um `translateX` das colunas. As contas (página de
      cada palavra pelo `offsetLeft`, quantas páginas, progresso) ficam em `utils/bookPages.ts`.
      Duas páginas lado a lado quando a área tem 760 px ou mais (no "automático"), uma na tela
      estreita. Mudar a letra ou a largura mantém na tela a primeira palavra que se lia. A
      palavra falada (Ouvir tudo, shadowing) e a palavra com foco viram a página sozinhas.
      Viram a página: os botões embaixo, ← → (fora das palavras) e PageUp/PageDown.
    - **Sem cabeçalho** (nenhuma tela tem mais o `PageHead`): a barra do livro tem "Ouvir tudo" e "Shadowing" à esquerda e "← Estante", "Aa" e "Marcadas" à direita; o título fica só para leitor de tela.
    - **Altura.** O livro ocupa o que sobra da janela (`fitBook`); a página
      declara `definePageMeta({ fullHeight: true })`, e o layout tira a folga de baixo.
    - **Progresso** = a dupla mais adiante que se viu (só aumenta); reabrir volta para ela.
    - **Ajustes ("Aa")** (`useReaderSettings`, `ReaderSettings.vue`): tamanho da letra (70 a
      160%), entrelinha, fonte (Manrope ou Literata, serifada), alinhamento e páginas por vez.
      Ficam só neste navegador (`prosa.leitor.ajustes`).
    - **Gaveta "Marcadas".** As marcas da sessão ficam numa gaveta lateral, fechada enquanto se
      lê (para não tirar a concentração). Abre pelo botão "Marcadas", pelo "Abrir o painel" do
      menu e pelo "Ver" do aviso de marcar; Esc fecha. Fechada, continua montada (com `inert`):
      o que se revelou num card não se perde. A legenda das cores fica nela.
  - `components/ReaderProse.vue`: clique e arraste com pointer events, então funciona com mouse e
    com toque. Esc cancela um arrastar no meio.
    - **Clique (ou toque) numa palavra ouve** (VUL-10), marcada ou não: nunca marca, não cria
      nada e não conta como ajuda. A palavra é gerada sozinha pelo `useAudio().playWord` (nunca
      recortada do áudio da frase), na voz de Configurações e pelo cache. Enquanto toca, ela
      fica roxo pastel (`hearing`, o fim vem do `onEnd`). Clicar de novo recomeça; outra palavra
      para a anterior; o "Ouvir tudo" pausa.
    - **Tocar mostra a leitura e o significado** (VUL-47, andaime `significado_ao_tocar`; sem ele
      o clique só ouve). O clique (ou Enter) também abre o balão `toque` (`ReaderBubble.vue`):
      a leitura e o significado curto em português do sentido mais comum (o primeiro do
      dicionário), com "Marcar para estudar" (ou "Abrir o painel"), "Traduzir a frase" e "Mais"
      (o menu de sempre). Com outros sentidos (ou leituras), só avisa: "Traduzir a palavra"
      acha o da frase. Vem do `GET /texts/:id/definition?glance=true` (`DefinitionView.glance`,
      `GlanceView`), que confere o andaime no servidor (`LanguageSettingsService.isOn`; desligado,
      `glance: null`). Só lê: não cria lexema, card nem ocorrência e não conta como ajuda. O
      português que falta é gerado pelo `SenseGlossService` (só o do sentido mais comum) e
      guardado no sentido; sem IA, vem o significado do dicionário em inglês. No shadowing, o
      clique só ouve. Esc fecha e devolve o foco à palavra, se veio do teclado.
    - **Menu de ações** (VUL-11, `UDropdownMenu` sem gatilho, apoiado na palavra pela
      `reference`). Abre pelo clique direito, por segurar o dedo (450 ms, cancelado se o dedo se
      mexe), pela tecla de menu ou Shift+F10 na palavra com foco e ao soltar um **arrastar**
      sobre várias palavras (arrastar seleciona o trecho, não marca direto). Fica embaixo ou em
      cima da palavra, nunca por cima. Mostra só o que cabe: "Abrir o painel" numa palavra
      marcada, "Marcar para estudar" no resto; "Já sei (neste sentido)", ou "Voltar a estudar"
      numa marca sabida (VUL-14, ver "Já sei" abaixo); e sempre "Ver a definição", "Traduzir a
      palavra" ("o trecho", num trecho) e "Traduzir a frase". Esc ou clicar fora fecha sem fazer
      nada. As outras ações entram pelas sub-issues da VUL-11.
      - **Ver a definição** (VUL-19, `GET /texts/:id/definition?charStart=&charEnd=`,
        `ReadingService.definition`): um `UPopover` junto da palavra com as definições no
        próprio idioma (`senses`, do WordNet no inglês, com a classe gramatical; sem sentidos,
        os `glosses` no idioma) de `Lexeme.visibleTo`. **Só lê:** não cria lexema, card nem
        ocorrência, não chama a IA e não conta como ajuda. A leitura (IPA) não vem: continua sob
        pedido, como no painel. O termo sai do mesmo `locate` do marcar. Sem definição, o
        popover diz e oferece "Marcar para estudar" (ou "Abrir o painel", numa palavra marcada)
        e "Traduzir a palavra" (a mesma do menu). O WordNet só cobre substantivos, verbos,
        adjetivos e advérbios: 297 das 8.652 palavras do inglês ficam sem definição, e são as
        mais comuns (the, of, that, is…). O popover diz isso quando o lexema existe.
      - **Traduzir** (VUL-22, `ReaderTranslationService`), em português, no mesmo balão junto da
        palavra que a definição (`ReaderBubble.vue`). Só sob pedido.
        - **A palavra** (`POST /texts/:id/word-translation`), para a leitura rápida: a frase vai
          inteira para a IA, com a palavra entre ⟦ ⟧, e volta só a palavra no sentido da frase
          ("like" gostar ou como). Resposta com mais de 200 caracteres não serve.
          `ai_calls.purpose = 'traducao_palavra'`.
        - **A frase** (`POST /texts/:id/translation`): a frase inteira (`sentenceAround`, no
          servidor), com o parágrafo como contexto. `ai_calls.purpose = 'traducao'`.
        - As duas usam a IA escolhida, na ordem de `AiKeyService.keys`, com os limites de
          gasto. Ficam em `reader_translations` (`scope` `palavra` ou `frase`, por usuário e
          idioma): a chave da frase é o sha256 dela; a da palavra, o sha256 da frase com a
          posição da palavra nela. O mesmo pedido, em qualquer texto dele, não paga de novo.
        - Sem IA, respondem 429/503 com `{ code, message }` (`TranslationUnavailable`) e o
          leitor só avisa. **Não contam como ajuda** nos cards (decisão do dono do produto).
      - A `reference` precisa existir desde a montagem (mesmo sem menu aberto): o Reka só repassa
        ao posicionamento as props que o conteúdo já tinha ao montar, e sem ela o menu fica fora
        da tela.
    - **Teclado:** o texto é uma parada só do Tab (roving tabindex); as setas andam pelas
      palavras, Enter ouve. Fechar o menu aberto pelo teclado devolve o foco à palavra.
  - `components/MarkPanelItem.vue`: o painel da marca (sentido, "não é esse", sugestão, ajuda,
    ouvir, "Já sei"/"Voltar a estudar", desmarcar). Depois de marcar (ou do "já sei" pelo menu),
    um aviso com "Desfazer" fica 6 segundos.
  - `pages/baralhos.vue`: um baralho por texto, numa lista à esquerda; à direita,
    as fichas do baralho aberto, cada uma com o sentido e as frases (filtro Todas / Estudando /
    Já sei / Arquivadas). O sentido sabido ganha o selo "já sei"; "Voltar a estudar", desmarcar e
    arquivar ficam no "⋯" da ficha: é ali que se vê e desfaz o que se disse saber. Trocar o
    sentido é só no leitor ("não é esse").
  - **Fonte chinesa:** entra por `:lang(zh)` no CSS, com o atributo `lang` igual ao locale do
    adapter.
  - **Voz:** sai do `useAudio` (ver "Áudio" abaixo). A voz do navegador é só o último recurso.

## Leitura por contexto e baralho

A unidade de estudo é a palavra NUM SENTIDO, vista num contexto, nunca a palavra solta. "like"
(gostar) e "like" (parecido) são dois cards; 行 xíng e 行 háng também.

- **Sentidos** (`senses`).
  - Do dicionário: `dictionary:import-senses` (entra no `db:dictionary`, idempotente). No
    mandarim, cada significado de cada leitura do HSK (CC-CEDICT) vira um sentido com `reading`;
    no inglês, cada sentido do WordNet, com a classe gramatical.
  - Criado pela IA para um usuário: `owner_user_id` preenchido e `source = 'ia'`, só dele até
    o admin promover. Quais sentidos alguém enxerga é decidido em `Sense.visibleTo(user)`.
- **Card.** Um por (usuário, sentido): `sense_id` nulo é "sentido a definir", no máximo um por
  palavra. `archived_at`: saiu da fila (`QueueService` ignora) e mantém o histórico. `known_at`:
  o sentido está sabido ("já sei", abaixo), também fora da fila.
- **Ocorrência.** `status`: `analisando`, `resolvida` ou `sem_analise`. `sense_chosen_by`:
  `ia` ou `usuario`. **A escolha do usuário sempre vence**: a IA nunca troca um sentido que ele
  escolheu. Quando o usuário troca o sentido da IA, a explicação e a leitura daquele sentido saem.
- **Regras do card** (`OccurrenceService`):
  - marcar é instantâneo e não chama a IA: nasce `analisando` (ou `sem_analise`, sem IA) no
    card "a definir";
  - pôr no sentido: se o card "a definir" só tem esta ocorrência, ele mesmo vira o card do sentido
    (o histórico fica); senão a ocorrência muda para o card do sentido, criado ou desarquivado;
  - card que fica sem ocorrência: sem revisão (nenhum card das frases respondido) é apagado; com
    revisão é arquivado;
  - pôr no sentido cria a nota da frase (ver "Revisão"); trocar de sentido solta a nota antiga.
- **Já sei (neste sentido)** (VUL-14). O saber é do SENTIDO, nunca da palavra solta: "like"
  (gostar) sabido não faz "like" (parecido) sabido.
  - **É uma marca.** "Já sei" pelo menu é `POST /texts/:id/marks` com `known: true`: a
    ocorrência nasce com `occurrences.known` e passa pelo mesmo caminho de marcar (a análise da IA
    acha o sentido; sem IA, a pessoa escolhe à mão, como no "não é esse"). Vale para trechos.
    Num lugar já marcado, `PUT /occurrences/:id/known` (`known`).
  - **Fica no card do sentido.** `cards.known_at` = o sentido está sabido: o card sai da fila
    (`QueueService` ignora, como o arquivado) e mantém o histórico. Um card em estudo do mesmo
    sentido também sai. Quem decide é `OccurrenceService.syncKnown`, a partir das marcas: o card
    do sentido é sabido quando alguma marca dele diz "já sei"; o card "a definir", só quando
    todas dizem (espera fora da fila; uma marca para estudar na mesma palavra o devolve).
    `syncKnown` roda ao marcar, ao pôr no sentido (inclusive no "não é esse", que leva o "já sei"
    junto), ao desmarcar e ao trocar o "já sei".
  - **Desfazer.** "Desfazer" (desmarcar) logo depois; "Voltar a estudar" no painel, no menu da
    marca sabida (`PUT /occurrences/:id/known` com `false`) ou no baralho
    (`DELETE /cards/:id/known`). Voltar a estudar vale para o sentido: todas as marcas do card
    deixam de dizer "já sei".
  - **Em outro texto**, a palavra sem marca não diz o sentido: fica `estudada`, nunca `sabida`, e
    não conta na cobertura. Para valer ali, a pessoa diz "já sei" nela também (e a análise
    confere o sentido daquele texto). Não há análise automática ao abrir o texto (decisão da
    VUL-14: custaria IA em toda abertura).
- **A IA por baixo** (`app/services/ai`, fora do core; o motor não sabe que ela existe).
  - `AiProvider` (JSON por saída estruturada, a chave entra em cada chamada) com dois provedores
    em `Ai.providers`, nesta ordem (o primeiro é o padrão de quem não escolheu):
    - `AnthropicProvider`: SDK oficial, chave do app `ANTHROPIC_API_KEY`, modelo `AI_MODEL`
      (`claude-sonnet-5-5`), effort `AI_EFFORT` (`medium`), fallback do servidor
      (`fallbacks: "default"`) ligado. `output_config.format` com json_schema; **nunca
      tool_choice forçado** (dá 400 nos modelos atuais);
    - `OpenAiProvider`: Responses API por `fetch` (sem SDK), chave do app `OPENAI_API_KEY`,
      modelo `OPENAI_MODEL` (`gpt-6.2-sol`), `text.format` json_schema com `strict: true`. A
      recusa vem como pedaço `refusal` e a resposta cortada como `status: incomplete`; crédito
      esgotado é 429 `insufficient_quota`.

    A resposta é validada com VineJS. `checkKey` confere a chave listando os modelos (sem gastar
    tokens).
  - **A IA e a chave de cada usuário** (`AiKeyService`, tela Configurações): ele escolhe a IA
    (`user_ai_settings`) e pode cadastrar a chave de cada uma. A ordem das chaves é decidida só
    em `AiKeyService.keys`: as do usuário (a IA escolhida primeiro) e depois as do app (a
    escolhida primeiro). Uma chave que falha (recusada, sem crédito, provedor fora) passa a vez
    para a próxima sem gastar a tentativa.
  - `SenseAnalysisService` junta as marcas `analisando` de um texto em UMA chamada por lote:
    parágrafo, frase, trecho, sentidos candidatos (até 40) e leituras do dicionário.
  - O servidor confere o que a IA não decide (`sense_analysis.ts`, puro): trecho idêntico ao
    texto, `sense_id` da lista da marca, leitura do dicionário (e a do sentido, quando ele tem),
    trecho sugerido existente e cobrindo a marca. Falhou: tenta mais uma vez; depois
    `sem_analise`.
  - Sem chave, sem crédito, com erro ou no limite de gasto: nada trava, a marca fica
    `sem_analise` e o usuário escolhe à mão.
  - O trecho maior sugerido nunca é aplicado sem o usuário aceitar.
- **A fila da análise** (`AnalysisQueue`). Sem Redis nem pacote: a tabela `occurrences` é a
  fila, e o agendador roda dentro do processo da API (espera 1,5 s para juntar as marcas do mesmo
  texto, um texto por vez). `providers/analysis_provider.ts` retoma o que ficou `analisando`
  quando a API sobe. Nos testes a fila fica desligada.
- **Gasto da IA.** `ai_calls` registra cada chamada (usuário, provedor, modelo, de quem era a
  chave em `key_owner`, tokens, custo, status), inclusive as que falharam. Limites em dólar no
  `.env`: `AI_USER_DAILY_USD` (0,5, dia de estudo) e `AI_MONTHLY_USD` (10, o app inteiro). Os
  limites valem só para as chaves do app e somam só `key_owner = 'app'`. Uma análise de uma
  marca custou ~US$ 0,006.
- **Ajuda.** O painel mostra direto só o que está no idioma do texto (definição e explicação em
  inglês num texto em inglês). Tradução, explicação em português e a leitura escolhida vêm pelo
  reveal (com `occurrenceId`), contado. Abrir "não é esse" também conta quando a lista traz tradução
  (o mandarim, e o inglês depois que os sentidos ganham o português da VUL-45).
- **Endpoints** (todos com login):
  - `GET` e `DELETE /occurrences/:id` (painel; desmarcar e "Desfazer");
  - `GET /occurrences/:id/senses` e `PUT /occurrences/:id/sense` (`senseId`);
  - `POST /occurrences/:id/suggestion` (aceitar o trecho maior);
  - `PUT /occurrences/:id/known` (`known`) e `DELETE /cards/:id/known` ("já sei" e "voltar a
    estudar");
  - `GET /decks?language=` e `POST /cards/:id/archive`;
  - `GET /ai/settings` (`AiSettingsView`), `PUT /ai/provider` (`provider`), `PUT` e
    `DELETE /ai/keys/:provider`.
- **Testes.** `FakeAiProvider` (`tests/fakes`) com `app.container.swap(Ai, () => Ai.with(...))`;
  para dois provedores, `new FakeAiProvider().named('claude')`. Nenhum teste chama a Anthropic
  nem a OpenAI; o `OpenAiProvider` é testado com um `fetch` falso. O `.env.test` deixa
  `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` e `ELEVENLABS_API_KEY` vazias. Há um teste sem trocar
  classes do container.

## Áudio

- **Fora do core.** O áudio é um serviço próprio na API (`app/services/audio`). O motor de revisão
  não sabe que ele existe.
- **Ordem**, decidida pelo `useAudio` no front e pelo `AudioService` na API:
  1. mandarim, palavra solta: a gravação humana do audio-cmn (`adapter.wordAudioPath`), no front;
  2. o arquivo já gerado para esse usuário, texto e voz (não gasta nada);
  3. cada provedor de `TtsProviders`, na ordem. Hoje só a ElevenLabs. Em cada um, primeiro a chave
     do próprio usuário e depois a chave do app;
  4. a voz do navegador, com um aviso discreto: uma vez por motivo e por sessão. Quando não há voz
     do idioma no navegador, o aviso aparece sempre.
- **Provedores.** Cada um implementa `TtsProvider` (`tts_provider.ts`): `defaultVoices`,
  `listVoices`, `synthesize` e `checkKey`. Os erros viram `TtsError` com um código. A ElevenLabs responde "sem crédito" com
  401, o mesmo código da chave errada, e o `detail.status` do corpo separa os dois.
  `voz_indisponivel` faz tentar a próxima voz candidata com a mesma chave. Os outros códigos passam
  para a próxima chave ou o próximo provedor; `provedor_fora` pula as outras chaves do mesmo provedor.
  - voice.ai **não** serve como segundo provedor: a API pública não tem mandarim.
- **BYOK.** Cada usuário pode cadastrar a própria chave da ElevenLabs na tela Configurações
  (`/configuracoes`, no rodapé da barra lateral).
  - A chave é conferida no provedor, guardada cifrada com a APP_KEY em `user_api_keys` (ver
    "Chaves dos provedores") e nunca volta inteira: a tela vê só os 4 últimos caracteres.
  - A chave do `.env` (`ELEVENLABS_API_KEY`) é a reserva: vale para quem não tem chave, ou quando a
    chave do usuário falha.
- **Cache.** Cada arquivo é do usuário (`audio_clips`, com `ownedByUser`): um usuário não
  reaproveita o áudio de outro.
  - A chave do cache é o sha256 de (provedor, voz, modelo, idioma, texto). O texto entra
    normalizado (NFC, sem espaços nas pontas). Os pedaços do "Ouvir tudo" já saem aparados, para
    o caractere 0 do alinhamento ser o caractere 0 do pedaço.
  - Pedidos iguais ao mesmo tempo esperam a mesma geração.
  - O nome do arquivo é aleatório, e o link é assinado e expira em 1 hora.
- **Arquivos (Drive).** `DRIVE_DISK=fs` em desenvolvimento (`apps/api/storage`, servido em `/files`).
  - Em produção é `s3`: o disco do Railway é apagado a cada deploy, então os arquivos vão para um
    bucket S3-compatível (Cloudflare R2 ou o bucket do Railway), configurado pelas variáveis `S3_*`.
  - O bucket não precisa ser público.
- **Gasto.** `audio_generations` registra cada geração: usuário, provedor, de quem era a chave
  (`user` ou `app`), caracteres e custo estimado.
  - Os limites valem só para a chave do app e somam só `key_owner = 'app'`.
  - O limite do dia por usuário é `TTS_USER_DAILY_CHARS`, e o dia vira à meia-noite de Brasília.
  - O teto do mês, somando todos os usuários, é `TTS_MONTHLY_CHARS`.
  - O áudio que vem do cache não conta.
- **Endpoints** (todos com login):
  - `GET /audio?text=&language=` devolve `{ url, cached, provider }`. Sem áudio, responde
    429 (limites) ou 503 (crédito, provedor, configuração) com `{ code, message, attempts }`
    (`AudioUnavailable`, no shared). O rate limit é de 60 pedidos por minuto por usuário. Com
    `provider` e `voiceId`, usa só aquela voz (a amostra em Configurações);
  - `GET /audio/timed?text=&language=` (`TimedAudioView`): o mesmo, mais o tempo de cada palavra
    (`words`, com a posição no texto sem os espaços das pontas). É a frase solta da revisão;
  - `GET /audio/settings`, `PUT` e `DELETE /audio/keys/:provider`;
  - `GET /audio/voices?language=` (`AudioVoicesView`), `PUT /audio/voices/:language` (`voiceId`)
    e `DELETE /audio/voices/:language` (volta para a padrão);
  - `GET /texts/:id/audio/pieces` (`TextAudioPiecesView`, não gera nada) e
    `GET /texts/:id/audio/pieces/:n` (`TextAudioPieceView`: o link e `words`, cada palavra com a
    posição no texto inteiro e `t0`/`t1` em segundos). Erros como o `GET /audio`;
  - `GET /texts/:id/audio/sentences` e `GET /texts/:id/audio/sentences/:n`: o mesmo, frase por
    frase, para o shadowing (ver abaixo).
- **Ouvir tudo, com o tempo de cada palavra** (`TextAudioService`, decisão na VUL-9).
  - O servidor corta o texto em pedaços (`speechPieces`, no shared): um por parágrafo (quebra de
    linha). Parágrafo maior que `TTS_MAX_TEXT_CHARS` (1.000) junta frases até o limite, e os
    pedaços do mesmo parágrafo mandam os vizinhos como contexto (`previous_text`/`next_text`,
    que não são cobrados e não entram no cache).
  - O áudio vem do `/with-timestamps` da ElevenLabs (mesmo preço). Vale o `alignment` (o texto
    como foi enviado), nunca o `normalized_alignment`.
  - `audio_clips.alignment` guarda o tempo **por caractere**, em ms, e não por palavra: as
    palavras saem do `adapter.tokenize` na hora (`spokenWords`). Um arquivo salvo sem o tempo é
    gerado de novo para quem pede o tempo, na mesma linha do cache (o arquivo antigo é apagado).
  - No front, `useAudio().playText` toca um pedaço por vez, pede o próximo enquanto o atual toca
    e entrega cada pedaço em `onPiece`. Se um pedaço falha, a voz do navegador lê dele até o fim.
  - O leitor usa `useReadAloud` (VUL-12): a cada quadro, o `currentTime` do pedaço diz a palavra
    falada (`wordAt`), que o `ReaderProse` pinta de roxo pastel (`.w.fala`, `--mk-fala`) e mantém
    na tela. O botão começa, pausa e continua; pausar não termina o pedaço. Sem o tempo (voz do
    navegador), toca sem destaque.
- **Shadowing no leitor** (VUL-13, `useShadowing`, `ReaderShadowing.vue`).
  - O servidor corta em frases (`speechSentences`, no shared: cada frase do parágrafo, inteira),
    e cada frase é **gerada sozinha**, nunca recortada do áudio do parágrafo, com as vizinhas do
    mesmo parágrafo como contexto e o tempo de cada palavra (`useAudio().playSentence`).
  - A volta numa frase: a voz fala (a palavra falada em roxo, o resto do texto apagado pela
    prop `focus` do `ReaderProse`), a pessoa repete e o app grava, depois toca a voz e a
    gravação, uma depois da outra. Aí ela escolhe: anterior, repetir, comparar de novo, próxima.
  - Dois modos: **repetir depois** (eco, o padrão) e **junto com a voz** (sombra: a gravação
    começa antes da voz e vai até 1,5 s depois dela). No eco, a gravação para sozinha num tempo
    proporcional à frase (`takeWindowMs`: 1,5× a voz + 1,5 s, entre 3 e 30 s) ou no "Terminei".
  - "Mais devagar" é o `slow` de sempre (o mesmo arquivo a 0,75) e vale na hora: a frase recomeça
    na velocidade nova. O `useAudio` põe também o `defaultPlaybackRate`, que o carregamento do
    arquivo usaria para voltar ao normal.
  - Começa pelo botão "Shadowing" (primeira frase) ou pelo menu da palavra ("Shadowing desta
    frase"). Clicar numa palavra só ouve na hora da escolha.
  - **Nada vai ao servidor nem é guardado**: a gravação é do `useRecorder`, só na aba; as vezes que cada frase foi treinada valem só com o texto
    aberto. Sem microfone, segue só ouvindo.
- **Um som por vez.** Cada `play`/`playWord` para o anterior do mesmo `useAudio`, mesmo o que
  ainda espera o link do servidor (ele não toca quando o link chega). `onEnd` avisa uma vez quando
  o som acaba, é parado ou nem tocou.
- **Lento (ditado).** `{ slow: true }` toca o mesmo arquivo com `playbackRate` 0,75
  (`AUDIO_SLOW_RATE`), sem gerar outro.
- **Vozes.** Cada usuário escolhe a voz de cada idioma em Configurações (`VoiceChoice.vue`,
  `VoiceChoiceService`, tabela `user_voices`).
  - A lista vem da conta da chave em uso: a do usuário, se ele cadastrou, ou a do app
    (`GET /v2/voices` da ElevenLabs: as vozes padrão e as que a pessoa adicionou à conta). As
    nativas do idioma vêm primeiro, depois as verificadas nele, depois as outras.
  - Só se escolhe uma voz da lista. "Ouvir" gera a `adapter.voiceSample` com a voz do seletor
    (passa pelo cache e pelos limites).
  - No `AudioService`, a voz escolhida vem antes das padrão, inclusive no cache: o arquivo da voz
    padrão só toca quando a escolhida não está salva nem dá para gerar com ela.
  - Quem não escolheu ouve a voz padrão do app, em `config/audio.ts` (hoje a Sarah, uma voz
    padrão da ElevenLabs verificada em inglês e em mandarim).
  - Voz nativa da biblioteca: a pessoa adiciona à conta dela no site da ElevenLabs, e ela aparece
    na lista. `node ace audio:voices --language=zh` lista as nativas da biblioteca.
- **Testes.** Nenhum chama a ElevenLabs.
  - A API troca os provedores com `app.container.swap(TtsProviders, …)` e `FakeTtsProvider`
    (`tests/fakes`), e usa o `drive.fake('fs')`.
  - O provedor da ElevenLabs é testado com um `fetch` falso.
  - O front troca o `useAudioApi` com `mockNuxtImport`.

## Resposta falada (VUL-38)

- **Fora do core**, em `app/services/speech`: `SttProvider` (fala → texto), `SttProviders` (a
  ordem; hoje só o `ElevenLabsSttProvider`, o Scribe v2, escolhido no teste da VUL-26:
  `scripts/vul-26-stt/RESULTADOS.md`) e `TranscriptionService`. O motor só vê o texto.
- **A gravação não fica.** `POST /speech/transcriptions` (multipart: `audio`, `language`,
  `durationMs`) passa o arquivo direto ao provedor, sem converter (webm/opus, mp4, ogg), e o
  controller apaga o upload temporário, dando certo ou não. O formato vem dos primeiros bytes
  (o Adonis confere), não do nome. Até 30 s (`MAX_SPEECH_MS`) e 2 MB.
- **Chaves e limites** como o áudio gerado: a chave do usuário da ElevenLabs (a mesma da voz)
  antes da do app; os limites valem só para a do app e somam `speech_transcriptions.key_owner =
  'app'`, em segundos: `STT_USER_DAILY_SECONDS` (900, dia de estudo) e `STT_MONTHLY_SECONDS`
  (36.000). A duração vem do navegador (é o que se cobra). Cada transcrição fica em
  `speech_transcriptions` (`created_at` do `Clock`). Sem transcrição, 429/503 com o corpo do
  `AudioUnavailable` (`TranscriptionUnavailableException`).
- `GET /speech/settings` (`SpeechSettingsView`): se dá para falar agora. Sem isso (ou sem
  `MediaRecorder` no navegador), o botão "Falar" some. Se no meio vier `nao_configurado`,
  `chave_invalida`, `sem_credito` ou um limite, ele some até a página abrir de novo.
- **Decisões da VUL-38:** todo card aceita a fala (ainda não há card só falado); falar e escrever
  contam igual na data. A tentativa guarda `attempts.spoken` e a transcrição em `typed`.
- **Front:** `useSpeechApi` (as chamadas), `useSpokenAnswer` (gravar → transcrever, com o
  `useRecorder`, que agora dá também `blob` e `durationMs`).
- **Testes:** `FakeSttProvider` com `app.container.swap(SttProviders, …)`; o arquivo "falado" é
  `fakeWebm(texto)` (um cabeçalho webm de verdade, para passar na validação). O Scribe é testado
  com um `fetch` falso. Há um teste sem a troca.

## Nota de pronúncia (VUL-40)

- **Fora do core**, em `app/services/speech`: `PronunciationProvider`, `PronunciationProviders` (hoje
  só o `AzurePronunciationProvider`, o Pronunciation Assessment, escolhido no teste da VUL-26:
  `scripts/vul-26-stt/RESULTADOS.md`) e `PronunciationService`. **É só retorno:** não grava
  tentativa, não conta como ajuda e não muda a data.
- **Contra o que a pessoa disse**, não contra a resposta certa: o texto de referência é a
  transcrição (o Scribe "corrige" tree → three, e a nota do som mostra o th errado). A gramática
  fica com a correção. Sem `EnableMiscue`.
- **WAV.** A REST de áudio curto do Azure não aceita webm: o navegador converte a gravação para
  WAV PCM 16 bits, mono, 16 kHz (`utils/wav.ts`, `toWav16k`, Web Audio). O servidor confere o
  cabeçalho (`wavSampleRate`) e recusa outro formato com 422.
- **`POST /speech/pronunciations`** (multipart: `audio` WAV, `language`, `text`, `durationMs`),
  `PronunciationView`: cada palavra no lugar dela no texto (`locateWords`), a nota, o nível e o
  som que pesou, com o nome e a dica do adapter, e onde ela está na gravação (`offsetMs`,
  `durationMs`). A gravação e a nota não ficam; só o registro em `pronunciation_assessments`
  (`created_at` do `Clock`). Sem nota, 429/503 com o corpo do `AudioUnavailable`
  (`PronunciationUnavailableException`). `GET /speech/settings` diz se há nota
  (`pronunciation`).
- **O nível** (`pronunciationLevel`, no shared, calibrado no teste): a nota da palavra é a média dos
  sons e dilui um som errado ("three" 76, th 9), então o pior som também decide. Treinar: palavra
  < 60 ou som < 30; mais ou menos: palavra < 80 ou som < 60; o resto, bem. No inglês o último som
  não conta (`adapter.skipLastSound`: o t de "want" sai baixo até na voz nativa).
- **Por idioma**, no adapter: o inglês pede os fonemas em IPA e tem a dica de cada som em
  `language/en_sound_guides.ts` (escrita à mão, para quem fala português); o mandarim recebe a
  sílaba com o tom ("ming 2") e a dica é a do tom (`adapter.soundGuide`). O mandarim ainda não foi
  testado com erros.
- **Chave e limites:** só a do app por enquanto (`AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION`; o
  Azure pede as duas, e ainda não há BYOK para ele). Os limites somam `key_owner = 'app'`, em
  segundos: `PRONUNCIATION_USER_DAILY_SECONDS` (600) e `PRONUNCIATION_MONTHLY_SECONDS` (16.000,
  abaixo das 5 h do plano grátis F0).
- **Front:** depois de transcrever, o `useSpokenAnswer` manda a mesma gravação (em WAV) à nota,
  sem esperar. Depois de conferir uma resposta falada, "Como você disse" (`PronunciationLine.vue`)
  pinta cada palavra: verde (bem), amarelo (mais ou menos), vermelho pastel (precisa treinar).
  Abrir uma palavra fraca toca a certa (`playWord`, gerada sozinha) e mostra a dica do som; "Ouvir
  você" toca só o trecho dela no WAV (`playLocal` com `fromMs`/`toMs`); "Treinar"
  (`useWordPractice`) toca a certa, grava a pessoa dizendo só a palavra e dá a nota dela.
- **Testes:** `FakePronunciationProvider` com `app.container.swap(PronunciationProviders, …)`;
  `fakeWav()` é um WAV de verdade. O Azure é testado com um `fetch` falso. Há um teste sem a
  troca. No front, `vi.mock('~/utils/wav')` (o teste não tem Web Audio).

## Chaves dos provedores (BYOK)

Cada usuário cadastra as próprias chaves na tela Configurações (`ProviderKeyCard.vue`), um cartão
por provedor, e escolhe a IA que o app usa:

- **ElevenLabs:** voz (ver "Áudio") e a transcrição da resposta falada (ver "Resposta falada");
- **Claude (Anthropic)** e **ChatGPT (OpenAI):** a análise do sentido, com explicação e tradução
  (ver "Leitura por contexto"). A pessoa escolhe qual usa; sem chave dela, vale a do app;
- **Mandarim (planejado):** uma IA mais treinada em mandarim, ainda não definida, com fallback
  no ChatGPT.
- Outros provedores podem entrar no futuro, mas não agora.

As regras valem para todas:
- a chave é conferida no provedor antes de guardar, fica cifrada no banco e nunca volta inteira;
- só o servidor chama o provedor;
- a chave do usuário vem antes da do app, e os limites de gasto valem só para a do app;
- a IA fica fora do core e nunca decide data (regra 7).

Todas ficam em `user_api_keys` (uma por usuário e provedor), lidas e gravadas só pelo
`ApiKeyStore` (`app/services/keys`). Quem confere a chave é o serviço de cada tipo
(`AudioKeyService`, `AiKeyService`), e cada rota só apaga chave do próprio tipo.

## Dicionário (etapa 1)

- **Tabelas.** O dicionário fica em `lexemes`, `lexeme_readings` e `glosses`, compartilhado e sem
  `user_id`. Só o admin altera, rodando os comandos de importação.
- **Carga.** `npm run db:dictionary` roda os três comandos de importação. Eles são idempotentes:
  - os lexemas entram por upsert em (language, term, sense), no índice parcial do dicionário
    compartilhado (`owner_user_id` nulo). O knex não sabe escrever o `WHERE` do índice, então o
    `ON CONFLICT` vai à mão;
  - as leituras dos lexemas importados são substituídas;
  - os significados de uma importação só substituem os da mesma `source`.
- **Mandarim** (`dictionary:import-zh`): o arquivo é `data/zh/hsk`, com o HSK 3.0 inteiro, níveis
  1 a 7–9 (`--max-level` muda), que dá 10.969 palavras.
  - Pinyin, nível e frequência vêm do arquivo; os significados em inglês vêm do CC-CEDICT.
  - Não viram leitura as formas que só dizem "variant of…" nem as de nome próprio, com pinyin
    maiúsculo. Assim 了 fica com `le` e `liǎo`.
- **Inglês** (`dictionary:import-en`): as fontes estão em `data/en`, com 8.652 entradas.
  - O nível CEFR vem do CEFR-J com a lista Octanove, o IPA americano do ipa-dict e a frequência
    do wordfreq.
  - Uma palavra listada em várias classes gramaticais vira uma entrada só, com o menor nível.
  - Expressões sem IPA na fonte ficam sem leitura.
- **Definições em inglês** (`dictionary:import-en-definitions`): vêm do Open English WordNet 2025
  (`data/en/oewn`, CC BY 4.0).
  - São até 3 por palavra do dicionário compartilhado, na ordem do WordNet, com `source = 'oewn'`.
  - O comando não cria lexemas nem dá definição a lexemas de usuário. Cobre 8.355 das 8.652
    palavras.
- **Português** (VUL-45, opção B). O significado em português de cada sentido (`senses.gloss_pt`) é
  gerado pela IA na primeira vez que alguém precisa e guardado no sentido, para todos: quem pede
  depois recebe do banco, sem IA (`SenseGlossService`, `app/services/ai/sense_gloss*.ts`).
  - Gera no reveal da tradução (só o sentido da marca) e no "não é esse" (todos os sentidos da
    palavra que ainda não têm, num pedido só, até 40). Um pedido por palavra; pedidos iguais ao
    mesmo tempo esperam o mesmo.
  - A IA devolve um significado curto, como num dicionário bilíngue ("gostar", "como, parecido
    com"). O servidor confere (`parseGlosses`): só os sentidos pedidos, um por sentido, não vazio,
    até 120 letras, uma linha. O que não serve fica sem português; a resposta inteira inválida tenta
    mais uma vez.
  - **Nunca sobrescreve:** grava só onde `gloss_pt` é nulo. A origem fica em
    `senses.gloss_pt_source`: `ia` ou `admin`.
  - **O admin corrige** com `node ace senses:gloss-pt <id> "texto"` (fica `admin`); sem texto, mostra;
    `--clear` apaga (a IA gera de novo na próxima vez).
  - Mesmas chaves e limites da análise (a chave de quem pediu, depois a do app),
    `ai_calls.purpose = 'significado'`. Sem IA, nada trava: o painel mostra o que já havia (o
    inglês) e avisa que o português não veio.
  - Os significados ficam no banco, nunca em `data/` (nada ali é gerado por IA).
  - Na tela, o português vem primeiro (`senseTexts`) e em destaque; o inglês fica como "em inglês". O
    "não é esse" mostra o português ao lado de cada sentido. Com sentido, `hasTranslation` é sempre
    verdadeiro (o português que falta é gerado no reveal).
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
- Commits pequenos, em português, um assunto por commit. O pre-commit hook (simple-git-hooks,
  instalado no `pnpm install`) roda `pnpm lint` antes de cada commit.

## Como rodar

```bash
pnpm install
cp apps/api/.env.example apps/api/.env    # preencha; APP_KEY: pnpm --filter api exec node ace generate:key
cp apps/web/.env.example apps/web/.env    # NUXT_PUBLIC_API_BASE=http://localhost:3333
npm run dev    # ou pnpm dev, num terminal só: db:up (Postgres na 5433), db:migrate,
               # shared em watch, API em :3333 e front em :3000. Precisa do Docker Desktop aberto.
npm run db:dictionary   # uma vez (e quando data/ mudar): HSK, inglês e definições do WordNet
```

Áudio gerado: preencha `ELEVENLABS_API_KEY` no `apps/api/.env` (opcional). A voz de cada idioma
se escolhe na tela Configurações.

Nota de pronúncia: preencha `AZURE_SPEECH_KEY` e `AZURE_SPEECH_REGION` no `apps/api/.env`
(opcional; recurso "Speech" no portal do Azure, plano F0 grátis).

IA: preencha `ANTHROPIC_API_KEY` e/ou `OPENAI_API_KEY` no `apps/api/.env` (opcionais; são a reserva de
quem não cadastrou a própria chave). Cada pessoa escolhe a IA e cola as chaves dela em Configurações.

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
Com o `npm run dev` aberto, a API ocupa a porta 3333 e os testes dela não sobem: rode com
`PORT=3334` (ex.: `PORT=3334 pnpm test`).

Mais cuidados nos testes:
- O pre-commit hook roda o lint na árvore de trabalho inteira, não só no que está no stage:
  para commitar uma parte, o resto também precisa passar no lint (ou vai para um `git stash`).
- Num `alterTable`, o knex não preenche o nome da coluna num `check` (`??`): escreva o
  `ALTER TABLE … ADD CONSTRAINT … CHECK` à mão.
- O pnpm só instala versões publicadas há mais de 1 dia (`minimumReleaseAge`). Não acrescente
  exceção em `pnpm-workspace.yaml`: escolha uma versão mais antiga.
- `testUtils.db().truncate()` limpa na **saída** do teste: ele devolve a função de limpeza.
  Num `group.setup`, devolva essa função, ou os dados vazam para o arquivo seguinte.
- O teste de tela do front (`apps/web/test/nuxt/reading_flow.spec.ts`) troca o `useReadingApi`
  por uma API em memória com `mockNuxtImport`. O mesmo fluxo com a API e o banco de verdade
  está em `apps/api/tests/functional/reading_api.spec.ts`.
- Os menus do Nuxt UI (Reka) saem num portal: procure em `document` (`[role="menuitem"]`), não
  no wrapper. O Reka escuta o Esc no `window`: o `KeyboardEvent` do teste precisa de
  `bubbles: true`. Desmonte a página no fim do teste, ou o menu aberto passa para o seguinte.
- Em comandos encadeados com `|` antes de um commit, use `set -o pipefail`. Senão um lint que
  falha passa despercebido.
- `created_at` de tabela com limite por dia ou por mês vem do `Clock`, nunca do `autoCreate`. Senão
  o `FixedClock` dos testes não enxerga as linhas.
- Coluna terminada em número vira snake_case com `_` antes do número (`last4` → `last_4`). Dê
  nome sem número no fim.
- Classe que o container cria (por `@inject()`) não pode ter parâmetro no construtor sem ela
  mesma ter `@inject()`; senão toda rota que a usa dá 500. Quem é trocado nos testes com
  `container.swap` precisa de pelo menos um teste **sem** a troca, ou o erro só aparece no
  navegador (foi o caso do `TtsProviders`).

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
- **Etapa 2 (fonte e leitor)**, concluída. Entregou:
  - colar um texto e ler com as cores do mock;
  - marcar palavra ou trecho, gerando card com a frase de origem e ocorrência;
  - lexemas do usuário e ajuda sob pedido contada;
  - cobertura e progresso;
  - o jieba no servidor e as definições do WordNet;
  - as telas Fontes e Leitor.
- **Etapa 3 (revisão)**, feita a tela Revisão, sempre de produção escrita, gravar a tentativa e
  ouvir na vida real. Na VUL-30 o degrau saiu: cada frase marcada num sentido vira vários cards
  (traduzir, cada mudança, criar), cada um com o próprio FSRS, escritos pela IA ao nascer. A tela
  Sessão continua vazia. Na VUL-38 todo card passou a aceitar a resposta falada. Ainda não
  entraram o traço a traço do caractere, as mudanças do mandarim (VUL-27) e a correção da
  produção livre. Na VUL-40 a resposta falada ganhou a nota de pronúncia por palavra (Azure).
- **Etapa de áudio**, concluída. Entregou:
  - o áudio gerado no servidor (ElevenLabs), com cache por usuário em disco ou bucket;
  - a chave do próprio usuário (BYOK) e a tela Configurações, com a voz de cada idioma;
  - os limites de gasto e o registro de cada geração;
  - o `useAudio` no lugar do `useSpeech`, com a opção lenta.
- **Leitura por contexto e baralho** (pedida antes da etapa 3), concluída. Entregou:
  - os sentidos do dicionário e a palavra num sentido como unidade de estudo;
  - a análise do sentido pelo Claude, em lote, conferida pelo servidor;
  - desmarcar, desfazer, arquivar, "não é esse" e a escolha manual;
  - a tela Baralhos.
- **Próxima (etapa 4)**: ainda não definida aqui. Sem o `docs/plano.md`, ela vem do prompt
  de cada etapa.
