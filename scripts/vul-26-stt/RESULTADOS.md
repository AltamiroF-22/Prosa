# VUL-26: transcrição e avaliação da pronúncia

Teste fora do app (`bench.mjs`, frases em `corpus.mjs`). Rodado em 11/12/2026.

## Como foi feito

- **Sem gravação humana.** As 28 frases (5 a 10 palavras, 1,3 a 3,7 s, média 2,2 s) foram geradas
  pela ElevenLabs:
  - `nativa`: voz americana (Sarah) lendo a frase certa (controle);
  - `br_leve`: voz brasileira (Roberta) lendo a frase em inglês;
  - `br_forte`: voz brasileira (Sandro) lendo a frase escrita "como se fala" ("Ai tchinque ai uiu
    gou tu dê bítchi");
  - `erro`: voz brasileira dizendo um erro de verdade (tree por three, tink por think, live por
    leave, she don't, I goed, we watch, he work, sem o "it", sem o "do").
- O áudio vai para o provedor como **webm/opus mono 48 kHz**, o mesmo que o `MediaRecorder` do
  Chrome grava, sem converter. `language_code=en`.
- Só havia chave da ElevenLabs. **OpenAI e Azure não rodaram** (sem chave no `.env` nem no banco).
  O script já os chama: basta pôr `OPENAI_API_KEY` ou `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION`
  no `apps/api/.env` e rodar `node scripts/vul-26-stt/bench.mjs --only=openai,azure`.

## Números (ElevenLabs Scribe)

| | Scribe v2 | Scribe v1 |
|---|---|---|
| WER nativa | 0% | 0% |
| WER sotaque leve | 4,8% (só "want to" → "wanna") | 0% |
| WER sotaque forte | 0% | 0% |
| Erros de gramática que aparecem | 4 de 6 | 4 de 6 |
| Erros de pronúncia que aparecem | 1 de 4 | 1 de 4 |
| Tempo (mediana / p90), frase de ~2 s | 395 / 505 ms | 468 / 550 ms |
| webm/opus direto | sim | sim |
| Preço | ~US$ 0,20–0,22/h (≈ US$ 0,0037/min; uma frase ≈ US$ 0,0001) | idem |

O que cada erro virou (v2):

| Disse | Transcreveu | |
|---|---|---|
| I have **tree** brothers | I have **three** brothers | corrigiu |
| I **tink** it is a good idea | I **think** it is | corrigiu |
| I want to **live** this city | I want to **live** this city | mostrou |
| Ai révi **tchrí** bróders (forte) | I Revi, **three** brothers | corrigiu |
| She **don't** like coffee | She **don't** like coffee | mostrou |
| Yesterday I **goed** | Yesterday I **go** | mudou o erro |
| We **watch** a movie last night | We **watch** a movie | mostrou |
| **He work** in a big hospital | **You work** in a big hospital | ouviu errado (o "h" brasileiro) |
| I think **is** a good idea | I think **is** a good idea | mostrou |
| **You have** any questions? | **You have** any questions? | mostrou |

**Controle da correção:** a voz americana, nítida, dizendo "I have tree brothers" também sai
"three brothers", mas "I have tree apples" sai "tree apples". O Scribe usa o contexto para trocar
a palavra que não faz sentido: o erro de pronúncia some justamente quando a frase é previsível,
que é o caso da revisão (a pessoa diz uma frase que o app conhece). O mesmo com "tink" → "think".

## Outros provedores (só preço e formato, sem teste)

- **OpenAI**: gpt-4o-transcribe US$ 0,006/min, gpt-4o-mini-transcribe US$ 0,003/min, whisper-1
  US$ 0,006/min. Aceita webm. Os modelos gpt-4o são conhecidos por "limpar" a fala ainda mais que o
  Whisper; a tendência é esconder mais o erro, não menos (a confirmar com a chave).
- **Azure Pronunciation Assessment**: nota por palavra e por fonema contra o texto de referência,
  com omissão/inserção (`EnableMiscue`). Cobrado como speech-to-text padrão (~US$ 1/h). A API REST
  de áudio curto **não aceita webm**: aceita ogg/opus e wav. O webm do Chrome passa para ogg sem
  recodificar (`ffmpeg -c:a copy`, troca só a embalagem), o que pede ffmpeg no servidor.

## Decisão proposta

- **Transcrição: ElevenLabs Scribe v2.** Já tem chave, BYOK e limites no app; entende o sotaque
  brasileiro forte; ~0,4 s por frase; webm direto; custo desprezível. Mantém a maioria dos erros de
  gramática, que é o que a correção da IA vai olhar na resposta falada (VUL-38). Rodar o OpenAI
  quando houver chave, só para confirmar.
- **Pronúncia: deixar para depois (VUL-40), e não pela transcrição.** A transcrição esconde 3 de 4
  erros de pronúncia quando a frase é conhecida, então "a palavra que saiu errada" não serve como
  nota de pronúncia. O candidato é o Azure Pronunciation Assessment; testar quando houver chave, e
  com gravações reais de duas ou três pessoas do grupo, porque a voz sintética "brasileira" não é
  um aluno de verdade.
- Para "travar o card até a pessoa falar": dá para fazer já com o Scribe (a transcrição prova que
  houve fala na frase certa), sem nota de pronúncia.

## Azure Pronunciation Assessment (rodado em 14/12/2026, para a VUL-40)

Recurso `prosa-speech`, plano gratuito F0, região `eastus`. O áudio vai como WAV (PCM 16 kHz
mono), pedido direto à ElevenLabs (`pcm_16000`), sem ffmpeg: é o que o navegador mandaria no
app depois de converter a gravação. `language=en-US`, `Granularity=Phoneme`, `EnableMiscue`.

| | nota média (0–100) |
|---|---|
| Voz americana | 97 |
| Sotaque leve | 94 |
| Sotaque forte | 88 |
| Frases com erro | 90 |

- **Não reprova o sotaque:** na voz americana nenhuma palavra fica abaixo de 80; no sotaque leve,
  2 palavras em 6 frases; no forte, as palavras que de fato saem carregadas (weekend, homework,
  today).
- **Gramática e palavra faltando: aparece sempre.** "doesn't" → 4, "watched" → 47, e "went",
  "it" e "do" saem como **omissão** (0). O Azure compara com a frase certa, então a palavra que
  não veio fica marcada.
- **Pronúncia: aparece no som, não na palavra.** A nota da palavra é a média dos sons e dilui o
  erro, mas a nota do som pega:

  | Disse | Palavra | Sons |
  |---|---|---|
  | **tree** brothers | three 76 | **th 9**, r 28, iy 89 |
  | **tchrí** (sotaque forte) | three 94 | **th 33**, r 54, iy 96 |
  | **live** this city | leave 94 | l 53, **iy 55**, v 98 |
  | **tink** it is | think 100 | th 100 (a voz gerada pode ter dito "think") |
  | think (voz americana) | think 97 | th 97 |

  3 de 4 erros de pronúncia aparecem no som. Na tela, a cor da palavra precisa vir do **pior som**
  dela, não da nota da palavra, e a dica ("o *th* de *three*…") sai do som que ficou baixo.
- **Tempo:** ~1 s por frase de 2 s. **Custo:** 0 no F0 (5 h/mês); depois, ~US$ 1/h.

**Limites do teste:** a voz "brasileira" é sintética, e o mandarim (`zh-CN`, com os tons) não foi
testado. Falta conferir com gravações reais do grupo (`gravacoes/<id>.wav`).
