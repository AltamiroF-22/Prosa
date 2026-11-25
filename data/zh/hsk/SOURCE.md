# HSK 3.0: vocabulário do mandarim

- **Arquivo:** `complete.json`, sem modificações.
- **Origem:** https://github.com/drkameleon/complete-hsk-vocabulary,
  commit `7ac65bf1a6387d35f1ade478906172a19311c7f9`.
- **Licença do projeto:** MIT, em `LICENSE` nesta pasta. © 2026 Yanis Zafirópulos.
- **Significados em inglês:** vêm do [CC-CEDICT](https://cc-cedict.org/), sob a licença
  [Creative Commons Attribution-ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  No banco eles ficam com `glosses.source = 'cc-cedict'`.
- **Frequência:** o projeto credita https://github.com/krmanik/HSK-3.0-words-list.

## Como o Prosa usa

Rode `node ace dictionary:import-zh` (dentro de `apps/api`). Ele importa os níveis 1 a 7–9 (o HSK 3.0 inteiro)
por padrão; mude com `--max-level`. Pinyin, níveis e frequência vêm deste arquivo, e nada
é gerado por IA.

- **Palavras e níveis:** só as palavras do HSK 3.0, que são as marcadas com `new-N`. O nível
  é o menor `new-N` da palavra.
- **Leituras:** o pinyin de cada forma, com o tom, na ordem do arquivo. A primeira é a principal.
  - Ficam de fora as formas que só dizem "variant of …". Por exemplo, a leitura liào de 了
    vem de 瞭 e fica de fora.
  - Também ficam de fora as formas de nome próprio, que têm pinyin com maiúscula, como o
    sobrenome Bái de 白.
- O conjunto `newest-N` que aparece no arquivo não está documentado no README do projeto, e
  por isso não é usado.

Para atualizar, baixe o `complete.json` de um commit novo, troque o hash acima e rode a
importação de novo.
