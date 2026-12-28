verified_sha: e10dc43bd927f74799b19453fd1eb257c0e7f356
fix_pass_sha: 12ea9054597571488b3d87caf632831d87f23765

# Revisão: Impact (OPE-34)

**Veredito: entrega o pedido no uso normal, com uma correção devida.** O critério 6 ("nenhum golpe some") não vale
em dois casos de página lenta, ambos com o golpe que mata. O terceiro achado é menor. Os critérios 2, 3, 4, 5, 7 e 8
passaram; o 1 passou, salvo a direção das faíscas no achado 3.

Como foi conferido: servidor real com banco descartável, Chromium, luta real contra um grumete, coleta real de algas e
mensagens do servidor aplicadas na página por `rpg.state.apply` para os estados que faltavam. As chamadas do WebGL
foram espionadas para ver a câmera e as partículas de cada quadro. `vitest` do cliente (61), `e2e/combat.spec.ts` (7) e
`e2e/crowd.spec.ts` (1) passaram.

## Findings

1. **Golpe que mata quem acabou de entrar na vista some por inteiro (critério 6; "nenhum golpe some").**
   `showHit` só cria o corpo se `state.entities` ainda tem o alvo. Se a entrada e a morte são ouvidas entre dois
   quadros, `leave` já o apagou, e `if (!struck) return` descarta clarão, faíscas, número e tremor.
   - Sonda: dois `tick` aplicados antes de um quadro: `enter: [m2]`; depois
     `leave: [m2], hits: [{target: m2, damage: 2, health: 0}]`.
   - Retorno: `flashes 0, sparks 0`, nenhum desenho de pontos, nenhum número. Controle, com o alvo vivo no segundo
     `tick`: `flashes 1, sparks 12`, número "2".
   - Quando ocorre: quadro acima de 600 ms, ou mensagens que chegam juntas depois de um soluço da rede. O teste de
     100 pessoas mostrou 2 quadros por segundo nesta máquina, sem placa de vídeo.

2. **O golpe que mata quem joga é desenhado fora da tela (critério 6, "inclusive o que mata").** Se a morte e a volta
   à vila são ouvidas entre dois quadros, o efeito nasce onde a pessoa caiu e a câmera já está na vila. O comentário
   de `noticeDeath`, em `world-state.ts`, já avisa que a queda dura um `tick` e que uma página lenta pode não a
   desenhar.
   - Sonda: `hits: [{target: eu, damage: 3, health: 0}]` e depois `enter: [eu em 45,50]`, antes de um quadro, com a
     pessoa em 70,20.
   - Retorno: os contadores sobem (`flashes 1, shakes 1`), mas o número fica em `left 1340px, top -397px` numa janela
     de 1100 x 700. A imagem treme na vila, sem nada à vista que explique. Repetido a partir de 19,34: `-669px, -243px`.

3. **Faíscas voam para o lado de quem bateu quando o atacante ainda não foi desenhado (critério 1, "para longe de quem
   bateu"). Menor.** `showHit` procura o atacante só em `this.characters`; sem ele, usa a posição do próprio alvo, e a
   direção vira sempre sul (+z), embora `state.entities` já saiba onde ele está.
   - Sonda: alvo em z=52 e atacante em z=53 entram e lutam no mesmo `tick`.
   - Retorno: a média das faíscas vai de z=52,00 a z=52,71, na direção do atacante. O mesmo golpe, com o atacante já
     desenhado, vai a z=51,44, o lado certo.

## Notes

- Conferido e certo: golpe de terceiros não move a câmera; golpe dado, recebido ou que mata a move; erro não clareia, não faísca nem treme; com movimento reduzido não há tremor e o número não salta.
- Conferido e certo: a posição na tela de um ponto do mundo, a mesma câmera usada pelo clique, não muda durante o tremor; nenhum clique foi dado no meio dele.
- Conferido e certo: 60 golpes de uma vez dão 256 partículas em uma chamada por quadro; com 100 pessoas e nenhuma luta, a cena fica em 129 chamadas e 537 mil triângulos.
- Conferido e certo: o clarão é nítido, some e devolve a cor; coleta real de algas brilhou uma vez; nível (experiência simulada na página) brilhou uma vez; experiência de luta sem nível não brilhou.
- O aviso "errou" passou de peso 700 para 800, porque a regra de `.damage, .miss` é comum; o pedido fala no "aviso de erro de hoje".
- Pela leitura: as faíscas nascem em um ponto só, no meio do corpo, e por isso ficam escondidas por ele no primeiro quadro; o clarão e o número aparecem.
- Alvo em movimento: o número e as faíscas saem da posição do quadro anterior; numa captura ficaram cerca de um corpo atrás. O número já fazia isso antes.
- Pela leitura: um segundo golpe durante o clarão só volta ao brilho cheio no quadro seguinte, porque `flash()` zera a idade e não a intensidade.
- Pela leitura: aba escondida acumula `glows` e `hits`; na volta, todos aparecem no mesmo quadro, até o teto de 256.
