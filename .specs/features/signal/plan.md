# Signal

**Approved**: 2026-12-29 - user: "aprovo o TDD de som, pode publicar no Linear" - dito ao TDD de Som, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at ff0bc74
**Fix pass:** done - o achado: a mensagem que acorda a pessoa na vila não toca moeda, item nem nível, embora seja nela que o que se perdeu sai da mochila
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: o som é do cliente

## Problem

A própria morte não tem som, apanhar soa como bater, e pedido de troca e mensagem só aparecem na tela. Evidência:
Design Doc de Som, "O que falta".

Quando isto for entregue, o que acontece com quem joga se ouve.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| outra pessoa fazer barulho à vontade na página alheia | limite por tempo real nas regras do som (D17) | 6, 7 |
| som de coisa que já passou, na entrada ou na volta da conexão | só mensagem de tick gera acontecimento; a de entrada é o ponto de partida | 8 |
| som ser a única notícia | cada sinal acompanha um aviso que já existe na tela (D16) | 9 |

## External behavior

None - nenhum terceiro é tocado

## Shape

Reusa a fila de acontecimentos do som (`WorldState.noises`), as regras puras de `sound/rules.ts` e o alto-falante.

1. in: `client/world-state` (exists) - nota morte própria, missão concluída, pedido e fala
2. `sound/rules` (exists) - golpe recebido, sinais, limite e a espera da morte
3. out: `sound/speaker` (exists) - toca, agora ou daqui a um instante; `scripts/assets/sounds` (exists) faz os sons

```mermaid
flowchart LR
    A[1. client/world-state] --> B[2. sound/rules] --> C[3. sound/speaker]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | none |
| shared code | none |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - reverter o pull request desfaz tudo

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-38, o que acontece comigo se ouve (P1)

**Acceptance Criteria**

1. WHEN um golpe acerta quem joga THEN SHALL tocar uma pancada surda, diferente do golpe dado; o erro segue como hoje
2. WHEN o golpe mata quem joga THEN SHALL tocar o golpe e, um quarto de segundo depois, o sinal de morte, uma vez; acordar na vila não toca
3. WHEN a última etapa da missão é entregue THEN SHALL tocar só o sinal de missão; moeda, item e nível da mesma mensagem se calam
4. WHEN alguém pede troca THEN SHALL tocar o sinal de pedido; o pedido ainda aberto não toca de novo
5. WHEN outra pessoa à vista fala THEN SHALL tocar um sinal discreto; a própria fala não
6. The sinal de mensagem SHALL tocar no máximo uma vez a cada 5 segundos, venha de quem vier
7. The sinal de pedido SHALL tocar no máximo um a cada 30 segundos por pessoa e um a cada 5 segundos no total
8. IF a página abre ou reconecta com o personagem já caído, a missão já concluída ou um pedido aberto THEN nenhum sinal SHALL tocar
9. The sinais SHALL só acompanhar o que já está escrito ou desenhado na tela
10. The sons novos SHALL ser feitos aqui ou CC0, com linha em `CREDITS.md`

## Out of scope

| Excluded | Why |
| --- | --- |
| variação dos efeitos antigos, ambientes, esquerda e direita | são Variation, Region e Direction |
| morte de outra pessoa | Design Doc |

## Assumptions

Os quatro defaults da fatia foram aprovados com o TDD; os demais são do agente.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| pancada | três gravações de `breaking and falling`, abafadas | já é efeito comum e não pode repetir | n |
| resumo anotado do acervo da vila | trocado pelo do arquivo que o OpenGameArt serve | o script, com ele, gera os mesmos bytes que já estavam no jogo | n |

**Open questions:** none - o que faltava o agente decidiu

## Answers

none - no question was asked

## Differences from the source

None - o produto segue a fatia

## Sources

- Linear OPE-38 - binding - título e linha
- Linear, Design Doc 80e357e0 - binding - fatia Signal, D16 e D17
- Linear, TDD 6a5595f9 - binding - seções 4 e 8
