verified_sha: c9cc64f5618223434afde6e849cd292993167e71
fix_pass_sha: 254d0f29d62ee75d7933c7373ccd36fdef3213c8

# Variation - revisão

**Veredito:** os quatro critérios são atendidos; há 1 achado no conteúdo de uma das gravações novas.

Conferido: `git diff 60f8449`, `sound/rules.ts`, `sound/speaker.ts`, `sound/voices.ts`, `sound/control.ts`, o Design Doc de Som (fatia Variation) e `effects.mp3` decodificado com ffmpeg contra `sounds.json`. Todo efeito comum tem 3 ou 4 trechos, cada sinal tem 1, nenhum trecho é mudo, os intervalos entre trechos têm pico de no máximo 0,014 e, dentro de um mesmo efeito, as gravações são diferentes (maior correlação: 0,73, entre `footstep05` e `footstep06`, que já existiam). Com vozes cheias, mudo, volume zero ou aba escondida, o que não toca não muda a "última" gravação. Antes do primeiro clique e durante o carregamento o jogo segue mudo, como antes. Os testes não foram rodados e ninguém ouviu o som: o que se diz sobre timbre vem da forma de onda e do espectro.

## Findings

1. **Errar passa a tocar um chiado contínuo de 1,2 s, cortado no meio** (`scripts/assets/sounds.ts`, `miss: mixed('air_01', 'air_02', 'air_03')`; `sounds.json`, `miss` em 4,646 s).
   - Entrada: `sfx100v2_air_01.ogg`, do acervo que o script usa (SHA-256 `0fc61b4494e2e893`), e o primeiro trecho de `miss` no `effects.mp3`.
   - Resultado: a fonte dura 2,64 s e o limite `LONGEST_SECONDS` a corta em 1,2 s. O RMS por 100 ms fica em 0,20 a 0,15 durante 1 s e ainda é 0,08 no último décimo. O espectro é um ruído largo (3 a 9 kHz) sem subida nem descida de golpe no ar.
   - Comparação: o erro de antes (`air_03`, que continua) dura 0,21 s e tem um décimo da energia. `air_02` dura 0,92 s.
   - Efeito: em um terço dos erros, em média um pouco mais por causa do não repetir, quem joga ouve cerca de 1 s de ar escapando, que não se parece com o erro que conhecia. Vale para o erro de quem joga e para o do monstro. O pedido é que o mesmo efeito varie, não que troque de natureza.
   - Sonda: `scratchpad/review-variation/air.py`, `air_01_spec.png` e `miss.png`.

## Notes

- `footstep09` é ao mesmo tempo passo macio e passo de madeira (correlação 1,0); com `rate` 0,9 na areia e na tábua, passar de uma para a outra pode tocar o mesmo som duas vezes seguidas, entre efeitos diferentes.
- `miss` `air_02` (0,92 s) é três a quatro vezes mais longo que o erro anterior; vale ouvir junto com o achado.
- `fall` ganhou `creature_hurt_01` e `creature_hurt_02`, que pelo nome são gemidos de dor e não de queda; não confirmado de ouvido.
- `mining` `rock_hit_01` dura 44 ms e `fishing` `splash_09` e `splash_10` concentram 90% da energia em 20 ms ou menos; já eram assim antes desta mudança.
- O Design Doc (fatia Signal, default 4) pede em cada fatia um áudio na issue com os sons antigos e novos; não há esse arquivo no diff e não conferi a issue.
- Um som cortado por falta de voz logo após começar ainda conta como o último tocado; não sondado.
