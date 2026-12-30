verified_sha: b44864d0a7b5eca8dda519909eb33abaf634e913

# Revisão: Direction (OPE-41)

**Veredito:** aprovado. O construído faz o que o pedido, a D19, a frase do TDD e os critérios 1 a 5 pedem. Nenhum defeito confirmado.

## Findings

Nenhum.

## Notes

- Sinal conferido contra a câmera: ela fica em `(sin yaw, cos yaw)` no plano x,z e o mapa usa y como z, logo a direita da tela é `dx cos yaw - dy sin yaw`, como em `sideOf`.
- Volume medido no Chromium (`OfflineAudioContext`, fonte de um canal, ganho √2): pan 0 sem a peça dá E=1, D=1; pan 0,001 dá 0,999 e 1,001; pan 0,7 dá E=0,330 e D=1,375; pan -0,7 é o espelho. A potência total é a de antes e nenhum ouvido fica mudo.
- No lado favorecido o som de um lado fica até 1,375 vez mais alto que antes (+2,8 dB); pelas contas, o pico de ganho por volta de 1 não é ultrapassado, porque o volume cai com a distância mais depressa do que o lado cresce.
- Em saída mono (soma dos dois canais dividida por 2), um som em pan 0,7 fica em 0,85 do que era.
- `effects.mp3` tem um canal (`ffprobe`), que é a premissa do fator √2; um arquivo estéreo no futuro a quebraria.
- Sem `createStereoPanner`, o som sai no centro com o ganho de antes; o `?debug` (`info.sides`) ainda mostra o lado pedido, não o tocado.
- O lado é medido a partir de quem joga, não do centro da câmera, que o segue com um pequeno atraso ao andar.
- Rodado: `sound.test.ts` (36 passam), `typecheck`, `lint` e `e2e/sound.spec.ts` (5 passam). Ninguém ouviu o resultado em alto-falantes.
