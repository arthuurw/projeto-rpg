# Direction

**Approved**: 2026-12-29 - user: "aprovo o TDD de som, pode publicar no Linear" - dito ao TDD de Som, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at 451e6ff
**Fix pass:** done - no changes needed
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: o som é do cliente

## Problem

Todo som sai do centro; só a distância muda o volume. Evidência: Design Doc de Som, "O que o código faz hoje".

Quando isto for entregue, o que está à esquerda na tela soa mais à esquerda, e o mesmo à direita.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| um ouvido ficar mudo | o desvio é limitado a 70% | 2 |
| o navegador sem suporte a lados dar erro | a peça de estéreo só é usada se existir | 5 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `StereoPannerNode` com entrada de um canal reparte com potência constante, e no centro cada lado fica em 0,707 | doc | especificação Web Audio, "StereoPanner algorithm"; o ganho de quem passa por ela é multiplicado por √2 |

## Shape

Reusa `Ears` e `Speaker`; o lado é decidido em `sound/rules`, que o `vitest` alcança.

1. `render/stage` (exists) - diz para onde a câmera está virada
2. `sound/rules` (exists) - calcula o lado de cada pedido
3. out: `sound/speaker` (exists) - toca do lado pedido

```mermaid
flowchart LR
    A[1. render/stage] --> B[2. sound/rules] --> C[3. sound/speaker]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | `?debug` passa a mostrar o lado do último toque de cada som |
| shared code | none |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - reverter o pull request desfaz tudo

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-41, o lado da tela (P1)

**Acceptance Criteria**

1. WHEN um passo, um golpe dado ou um trabalho acontece à esquerda ou à direita na tela THEN SHALL soar mais desse lado, também depois de a câmera girar
2. WHEN o som tem lado THEN o desvio SHALL crescer com a distância na horizontal da tela, até 70% a 16 quadrados
3. WHEN acontece algo com quem joga (golpe recebido, erro de quem o ataca, sinais, ganhos, mochila) ou um botão é clicado THEN SHALL soar no centro
4. WHEN o som é ambiente THEN SHALL ficar no centro
5. IF o navegador não tem a peça de estéreo THEN tudo SHALL soar no centro, sem erro

## Out of scope

| Excluded | Why |
| --- | --- |
| som em três dimensões | recusado no Design Doc |
| seguir o som enquanto toca | o TDD fixa o lado quando começa |
