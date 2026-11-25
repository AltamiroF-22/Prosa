# Open English WordNet 2025: definições em inglês

- **Arquivo:** `english-wordnet-2025-json.zip`, sem modificações. É o asset da release
  [`2025-edition`](https://github.com/globalwordnet/english-wordnet/releases/tag/2025-edition)
  de https://github.com/globalwordnet/english-wordnet.
- **Licença:** CC BY 4.0, com o aviso de copyright do Princeton WordNet. Os textos estão em
  `LICENSE.md` e `WNDB_License.txt` nesta pasta, da tag `2025-edition`.
- **Atribuição exigida:** citar o Princeton WordNet e o Open English Wordnet team.
  - Princeton University, "About WordNet." WordNet. Princeton University. 2010.
  - John P. McCrae et al., *Open English WordNet*, https://en-word.net/

## Como o Prosa usa

Rode `node ace dictionary:import-en-definitions` dentro de `apps/api`, depois de
`dictionary:import-en`. Os dois já estão em `npm run db:dictionary`.

- **Quais palavras:** só as do dicionário compartilhado de inglês, que vêm do CEFR-J. Nenhum
  lexema é criado, e os lexemas que os usuários criaram não recebem definição.
- **Quantas definições:** até 3 por palavra (mude com `--max`). A ordem é a do WordNet: o
  primeiro sentido de cada classe gramatical, depois o segundo, e assim por diante.
- **Texto:** a definição vai exatamente como está no arquivo, com `glosses.lang = 'en'` e
  `source = 'oewn'`.
- **Carga repetida:** substitui só as definições `oewn`. As de outras fontes, como uma
  tradução em português feita à mão, ficam intactas.
- **Ordem dos sentidos:** é a do arquivo. O primeiro sentido de uma palavra nem sempre é o mais
  útil para quem está aprendendo. Em "trust", por exemplo, o primeiro sentido de substantivo é
  o jurídico.
