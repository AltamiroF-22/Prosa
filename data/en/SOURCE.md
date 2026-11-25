# Inglês: nível, pronúncia e frequência

O comando `node ace dictionary:import-en`, rodado dentro de `apps/api`, junta três fontes
abertas. Os arquivos estão sem modificações, cada um na sua pasta com a licença ao lado.

| Pasta | O que dá | Origem (commit) | Licença |
|---|---|---|---|
| `cefrj/` | as palavras e o nível CEFR (A1–C2) | [openlanguageprofiles/olp-en-cefrj](https://github.com/openlanguageprofiles/olp-en-cefrj) (`d4e45b75b38f27b30dfc5c44d8c571aec7e7092f`) | CEFR-J Wordlist 1.5: uso gratuito em pesquisa e em produto comercial, citando a fonte (© Tono Laboratory, TUFS). Octanove C1/C2 1.0: CC BY-SA 4.0. |
| `ipa-dict/` | a leitura em IPA (inglês americano) | [open-dict-data/ipa-dict](https://github.com/open-dict-data/ipa-dict) (`972cd67dd5f96bc5660e28070cde26e3928abcd7`) | MIT. O `en_US` vem do cmudict-ipa de @lingz, que deriva do CMU Pronouncing Dictionary (BSD). |
| `wordfreq/` | a posição na lista de frequência (top 25 mil) | [aparrish/wordfreq-en-25000](https://github.com/aparrish/wordfreq-en-25000) (`9650fa612e121beb6126b9b4d7344da287013c6e`), exportado do [wordfreq](https://github.com/rspeer/wordfreq) | CC BY-SA 4.0 |

## Citações exigidas

- The CEFR-J Wordlist Version 1.5. Compiled by Yukio Tono, Tokyo University of Foreign
  Studies. http://www.cefr-j.org/
- Octanove Vocabulary Profile C1/C2 (ver 1.0), Octanove Labs. http://www.octanove.com/
- wordfreq: Robyn Speer, *LuminosoInsight/wordfreq*, https://github.com/rspeer/wordfreq.
  O wordfreq inclui dados do SUBTLEX, e os autores do SUBTLEX (Brysbaert, New et al.) pedem
  crédito e que fique claro que os dados deles são livres:
  http://crr.ugent.be/programs-data/subtitle-frequencies

## Como o Prosa usa

- **Termo:** um por palavra. Quando o CEFR-J lista a mesma palavra em mais de uma classe
  gramatical (light, substantivo e adjetivo), vira uma entrada só com o menor nível.
- **Grafias alternativas:** em `adviser/advisor`, o termo é a primeira grafia. As outras servem
  só para achar a pronúncia e a frequência.
- **Tipo (`kind`):** `phrase` quando o termo tem espaço (bus stop), `word` nos outros casos.
- **Leituras:** todas as pronúncias do ipa-dict, na ordem do arquivo. A primeira é a principal.
  Expressões que o ipa-dict não tem ficam sem leitura; nada é gerado.
- **Frequência:** a posição da palavra no wordfreq. Fica nula se a palavra estiver fora das
  25 mil primeiras.
- **Significados:** nenhuma destas fontes traz significados. Ficam vazios nesta etapa.
