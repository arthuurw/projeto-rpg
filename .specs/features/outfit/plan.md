# Outfit

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** o objetivo da sessão, escrito pelo dono, diz o que fazer sem o pacote pago: "a OPE-28 entrega os trajes gratuitos e fica aberta, com o metal registrado como pendência do dono"
**Review:** sent at fd14649
**Fix pass:** done - nenhum achado; das notas: cor que não existe cai no traje comum em vez de derrubar o quadro, e as escolhas foram para `.specs/STATE.md` (AD-064)
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: nada é gravado, e a página antiga já recebe a recusa de versão

## Problem

Quem veste gorro ou colete não vê diferença nenhuma no corpo, e os outros também não. O equipamento só existe no
painel. Evidência: Design Doc de Direção de arte, resumo, item 1, e fatia Outfit.

Quando isto for entregue, o que se veste na cabeça ou no tronco aparece no corpo, para todos à vista.

## Must never

Lista do agente, a partir de D9, D10 e D13; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| alguém ficar sem roupa ou invisível por vestir algo sem traje | sem traje definido vale o comum, na mesma função que escolhe o resto | 3 |
| item novo de cabeça ou de tronco entrar sem traje sem que ninguém note | teste sobre todos os itens; os seis de metal estão nomeados nele, à espera do pacote | 6 |
| trocar de roupa passar de uma chamada ou de 6 mil triângulos | a malha é refeita inteira, com as mesmas partes medidas pelo script | 5 |

## External behavior

None - nenhum terceiro é tocado

## Shape

O servidor passa a contar o que vai na cabeça e no tronco; o conteúdo diz como cada item se mostra; o cliente
costura a malha de novo só quando muda.

1. in: vestir ou tirar -> `apps/server/src/game.ts` (exists) - `look` leva `head` e `body`
2. `packages/protocol/src/index.ts` (exists) - a mensagem, e a versão sobe para 11
3. `packages/content/data/items.json` (exists) - `model` diz o traje e a cor, como em `ranger/2`
4. `apps/client/src/render/people.ts` (exists) - do que se veste ao que se vê
5. out: `apps/client/src/render/characters.ts` (exists) - refaz a malha daquela pessoa

```mermaid
flowchart LR
    G[1. game.ts] --> P[2. look]
    P --> C[5. characters.ts]
    I[3. items.json] --> R[4. people.ts]
    R --> C
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | a página aberta com a versão 10 recebe a recusa que já existe e recarrega |
| shared code | `Look` ganha dois campos - quem o monta: `apps/server/src/game.ts` e `apps/client/src/world-state.ts` |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

| Method | Route | Purpose | Success | Refused |
| --- | --- | --- | --- | --- |
| WebSocket | `look` (`head`, `body`) | o id do item vestido em cada lugar, ou vazio | mensagem de tick e de entrada | versão 10 é recusada no `hello`, como hoje |

## Landing

None - reverter o pull request desfaz tudo

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-28, o que se veste aparece (P1)

**Acceptance Criteria**

1. WHEN alguém veste ou tira um item de cabeça ou de tronco THEN todos à vista SHALL ver a mudança na próxima atualização do mundo, e quem chega depois SHALL ver como está
2. WHILE um gorro ou capuz está vestido the hair SHALL não aparecer
3. IF o item não tem traje definido THEN o corpo SHALL mostrar o traje comum
4. WHILE alguém trabalha ou está caído the clothes SHALL ficar como estão; só as mãos mudam
5. The dressed body SHALL continuar em uma chamada e até 6 mil triângulos
6. Every item de cabeça ou de tronco SHALL ter traje no conteúdo, salvo elmo e couraça de cobre, ferro e aço de maré, que esperam o pacote pago

## Out of scope

| Excluded | Why |
| --- | --- |
| elmo e couraça de metal | a armadura de cavaleiro só vem na versão paga dos trajes; pendência do dono |
| pernas e pés | mudam regras e balanceamento (Design Doc) |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| gorro de lã | o capuz do patrulheiro, marrom | é a única peça de cabeça gratuita | n |
| capuz do faroleiro | o mesmo capuz, escuro | distingue-se do gorro pela cor | n |
| colete acolchoado | o traje inteiro do patrulheiro, verde-oliva | as peças do pacote são um conjunto | n |
| metal, até haver o pacote | o traje comum | uma peça de pano com cor de metal enganaria quem vê | n |

**Open questions:** as premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

- D13 pede que os três metais se distingam de longe; sem o pacote pago eles mostram o traje comum. A issue fica aberta até ele chegar - Confirmed: y - texto do dono em `Settled mid-build`

## Sources

- Linear OPE-28 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Outfit, D9, D10, D13 e D15
- Linear, TDD cea13468 - binding - seções 4.4, 4.5, 8 e 11
