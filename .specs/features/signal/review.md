verified_sha: 6d108e99213d2ee2234f3e7fede5127bf948df3d
fix_pass_sha: 6e7565e83d905e56cd0d81eff02ca2ea0adac38c

# Revisão: Signal (OPE-38)

**Veredito: não aprovado.** Um achado: acordar na vila depois de perder coisas ainda toca som. Os cinco sinais novos, os limites da D17 e o silêncio na entrada se comportaram como pedido no que foi conferido.

## Findings

### 1. Acordar na vila toca moeda ou item (critério 2, "acordar na vila não toca")

Quem morre e perde algo ouve `coins` ou `item` na mensagem que o devolve à vila. O inventário só muda quando a lápide é gravada (`settleChange` em `packages/rules/src/world.ts`), na mesma mensagem da volta, e `noticeThings` (`apps/client/src/world-state.ts`) trata a perda como coisa mudando de lugar. O mesmo vale para quem abre a página já caído: o primeiro tick depois da gravação toca, embora a entrada em si seja muda.

O comportamento já existia em f4f5994; a mudança não o corrigiu, e o critério 2 o proíbe. O teste "not of waking up" não o alcança porque só muda `health`, sem o inventário que o servidor manda junto.

Sonda: vitest temporário (removido) ligando `createGame` real, no mapa do jogo, a `WorldState` e `Ears`, com o gravador respondendo `written`.

| Entrada | Devolvido |
| --- | --- |
| vivo com 1 de vida e 100 moedas, ataca o monstro e morre | `tick@1 health=0 [punch,hurt,death+0.25]`, `tick@2 health=10 [coins]` |
| entra caído (`health: 0`) com 100 moedas | `welcome []`, `tick@3 health=10 [coins]` |
| entra caído com 5 minérios de cobre | `welcome []`, `tick@3 health=10 [item]` |
| entra caído sem nada | `welcome []`, `tick@2 health=10 []` |

## Notes

- O limite é gasto mesmo quando nada se ouve (mudo, antes do primeiro clique, volume zero): um sinal logo depois pode calar por até 5 s, ou 30 s para pedido da mesma pessoa (lido em `Ears.allows`, sem sonda).
- Aba escondida nos 0,25 s entre o golpe e o sinal de morte: o contexto suspende e o sinal toca na volta (lido, sem sonda).
- `REWARDS` não inclui `gathered`: hoje a missão paga só `smithing`, `cooking` e `vitality`, mas uma missão que pague `mining` ou `fishing` tocaria `gathered` junto do sinal de missão.
- Pedido calado pelo limite não toca depois, mesmo ainda aberto na tela; é o que a D17 permite.
- Reconexão, outra aba, volta a aba escondida, pedido repetido enquanto aberto, própria fala e fim de missão: conferidos por leitura do servidor e do cliente, sem problema.
- O hash de `park_ambience_birds.wav` mudou em `scripts/assets/sounds.ts`; a reprodução dos mp3 pelo script não foi conferida (exige baixar os pacotes). Os trechos novos de `effects.mp3` têm áudio (`volumedetect`).
- Rodados: `apps/client/test/sound.test.ts` e `world-state.test.ts` (33 passam); e2e não foi rodado.
