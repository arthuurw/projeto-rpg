# Monster

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at e9a34f8
**Fix pass:** done - nenhum achado; das notas: o verde do marujo ficou mais gasto. Fica para o dono saber: o Minecraft tem um morto-vivo chamado "Drowned", nome em inglês igual ao dos nossos afogados, anterior a esta fatia; modelo e traje são outros
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: é conteúdo e desenho

## Problem

Os três afogados ainda são os bonecos antigos, de cabeça grande, ao lado de pessoas de corpo adulto. Evidência:
Design Doc de Direção de arte, resumo, item 1, e fatia Monster.

Quando isto for entregue, eles têm corpo adulto e jeito próprio de andar, e se reconhecem de longe como inimigos.

## Must never

Lista do agente, a partir de D9, D10 e D14; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| um afogado ser confundido com uma pessoa | pele fria, que nenhum tom de pessoa tem, conferida por teste; anda arrastado e curvado | 1, 2 |
| o alvo do clique mudar de tamanho com o corpo | o cilindro invisível de `stage.ts` não olha para o corpo | 4 |
| número de luta mudar com a arte | só `model` muda em `monsters.json` | 5 |

## External behavior

None - nenhum terceiro é tocado

## Shape

O afogado é uma pessoa costurada com as mesmas partes: o conteúdo diz corpo, cabelo, traje, cores e porte, e ele usa
outras animações do mesmo pacote.

1. in: `packages/content/data/monsters.json` (exists) - `model` diz corpo, traje e porte
2. `apps/client/src/render/people.ts` (exists) - do conteúdo às partes, recusando o que não existe
3. `apps/client/src/render/characters.ts` (exists) - costura, com as cores gastas e o jeito de afogado
4. out: `apps/client/src/render/stage.ts` (exists) - põe no mundo, como hoje

```mermaid
flowchart LR
    M[1. monsters.json] --> P[2. people.ts] --> C[3. characters.ts] --> S[4. stage.ts]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | none |
| shared code | saem o esqueleto antigo, as animações dele e a junção de malhas; `scripts/assets/models.ts` só faz cenário e o que vai nas mãos |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - reverter o pull request desfaz tudo

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-30, afogados de corpo adulto (P1)

**Acceptance Criteria**

1. The three kinds SHALL se distinguir por traje e porte, do mais fraco ao mais forte, sem ler o nome, e nenhum SHALL ter pele de pessoa
2. WHILE fora de luta the monster SHALL oscilar parado e andar arrastado; WHILE em luta SHALL correr
3. WHEN um afogado cai THEN SHALL ficar onde caiu pelo tempo de hoje e deixar de receber clique
4. The click target SHALL ter o tamanho de hoje, e o nome SHALL ficar acima da cabeça de cada porte
5. The numbers de luta, vida e itens SHALL não mudar
6. The body de cada afogado SHALL custar uma chamada e até 6 mil triângulos

## Out of scope

| Excluded | Why |
| --- | --- |
| arma na mão dos afogados | o conteúdo não diz que eles têm uma |
| monstros novos | o marco troca a pele, não o mundo |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| grumete | camisa clara de camponês, cabelo comprido, 10% menor | parece alguém comum que se afogou | n |
| marujo | traje verde de patrulheiro, barba | meio-termo | n |
| contramestre | traje escuro com capuz, 20% maior | o mais perigoso tem de se ver primeiro | n |
| golpe | as garras do pacote | eles não têm arma | n |

**Open questions:** as premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-30 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Monster, D9, D10, D14 e D15
- Linear, TDD cea13468 - binding - seções 4.5, 8 e 11
