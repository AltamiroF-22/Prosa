# Áudio do mandarim: gravações de palavras por uma falante nativa

- **Arquivos:** `cmn-{palavra}.mp3`, com 8.596 palavras e caracteres. São MP3 a 24 kbps,
  da pasta `24k-abr/hsk` do repositório.
- **Origem:** https://github.com/hugolpz/audio-cmn, commit
  `f759a0f18f27690742957619e1248ed91e9b3f2c`. Os arquivos foram copiados sem nenhuma alteração.
- **Gravação:** Yue Tan, para a Université de Caen, com o Shtooka Recorder, na coleção SWAC
  (http://swac-collections.org). A curadoria e a compressão para MP3 são de Hugo Lopez
  (PLIDAM, INALCO).
- **Licença:** [Creative Commons Attribution-ShareAlike 3.0 United States](https://creativecommons.org/licenses/by-sa/3.0/us/).
  O texto original está em `LICENSE.txt`: é o readme da coleção na Shtooka, copiado de
  `packs.shtooka.net/cmn-caen-tan/readme.txt` pelo web.archive.org, porque o site saiu do ar.
  O README do repositório está em `README.upstream.md`.
- **Atribuição:** gravações de Yue Tan (Université de Caen, coleção Shtooka/SWAC), CC BY-SA 3.0 US.

## Como o Prosa usa

O botão "Ouvir" de uma palavra em mandarim toca a gravação `cmn-{palavra}.mp3`, quando ela
existe. O caminho vem de `LanguageAdapter.wordAudioPath`.

Palavras sem gravação, frases e o ditado usam a voz do navegador. Das 10.969 palavras do HSK
3.0, 6.895 têm gravação. A lista da gravação é a do HSK 2.0, de 2000; por isso parte das
palavras novas do HSK 3.0 não está aqui.
