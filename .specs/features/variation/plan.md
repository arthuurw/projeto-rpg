# Variation

**Approved**: 2026-12-29 - user: "aprovo o TDD de som, pode publicar no Linear" - dito ao TDD de Som, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at 9684949
**Fix pass:** done - o achado: as duas gravações novas de errar foram cortadas no tamanho de um golpe no ar (até 0,3 s), com teste
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: o som é do cliente

## Problem

Errar, cair e clicar têm uma gravação só; madeira, pescar, coletar e moeda têm duas. Em luta longa o mesmo som se repete.
Evidência: Design Doc de Som, fatia Variation.

Quando isto for entregue, nenhum efeito comum toca duas vezes seguidas com a mesma gravação.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| efeito comum novo entrar sem variação | teste sobre o arquivo de sons, com a lista dos sinais | 3 |

## External behavior

None - nenhum terceiro é tocado

## Shape

1. in: `scripts/assets/sounds` (exists) - mais gravações dos mesmos acervos
2. `sound/rules` (exists) - escolhe a gravação sem repetir a anterior
3. out: `sound/speaker` (exists) - toca a escolhida

```mermaid
flowchart LR
    A[1. scripts/assets/sounds] --> B[2. sound/rules] --> C[3. sound/speaker]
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

### S1: OPE-39, sem repetir (P1)

**Acceptance Criteria**

1. WHEN um efeito comum toca THEN SHALL sair uma de pelo menos três gravações
2. WHEN o mesmo efeito toca de novo THEN SHALL não ser a gravação anterior
3. IF um efeito comum entra com menos de três gravações THEN o teste SHALL falhar
4. WHEN um sinal toca THEN SHALL ser sempre a mesma gravação

## Out of scope

| Excluded | Why |
| --- | --- |
| ambientes, esquerda e direita | são Region e Direction |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| terceira moeda e passo de madeira | moeda do acervo RPG; o passo, um terceiro do Kenney | os acervos não têm três do mesmo autor com esse nome | n |

**Open questions:** none - o que faltava o agente decidiu

## Answers

none - no question was asked

## Differences from the source

None - o produto segue a fatia

## Sources

- Linear OPE-39 - binding - título e linha
- Linear, Design Doc 80e357e0 - binding - fatia Variation
