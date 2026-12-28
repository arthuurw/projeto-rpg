# Character

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at d4d2b37
**Fix pass:** done - os 3 achados, pela raiz: a queda toca três vezes mais rápido e termina antes de quem morre acordar (1), o script só grava depois de fazer tudo (2), e o cabelo curto é o de cada cabeça (3). Das notas, também: o escudo passou para o lado de fora do braço
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: é desenho no cliente

## Problem

Quem entra no jogo vê bonecos de cabeça grande, e o dono os reconhece como desenho, não como RPG. Evidência:
Design Doc de Direção de arte, resumo, item 1 ("Corpo adulto e vestido"), e fatia Character.

Quando isto for entregue, toda pessoa do mundo tem corpo adulto e traje comum, anda, luta, trabalha e morre, e
cada uma se parece sempre com ela mesma.

## Spike

A pergunta era se corpo, cabelo e traje cabem em uma chamada e 6 mil triângulos, e aceitam as animações. **Cabem.**

| Medida | No pacote | No jogo |
| --- | --- | --- |
| cabeça com olhos e sobrancelhas | 4,6 e 5,3 mil | 1,25 mil |
| cabelo | 0,8 a 3,3 mil | até 950 |
| traje de camponês | 12,9 e 13,6 mil | 3,8 mil |
| traje de patrulheiro, sem capuz | 24,8 mil | 3,8 mil |
| pessoa vestida | 18 a 33 mil | até 6 mil, 1 chamada |

- Os trajes 3.0 são para corpos que a versão gratuita não traz; os da pasta `Legacy` do mesmo pacote encaixam.
- Os três pacotes têm os mesmos 65 ossos. O giro de cada osso passa direto; só a altura do quadril é ajustada.

## Must never

Lista do agente, a partir de D9, D10, D14 e D15; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| pessoa acima de 6 mil triângulos ou de uma chamada | o script reparte o limite entre as partes e para se alguma não couber; um teste soma todas as combinações dos arquivos | 1, 2 |
| a mesma pessoa mudar de cara entre telas ou entradas | a aparência é uma função do id, sem sorteio nem relógio | 4 |
| clique, posição ou ritmo do jogo mudar | só `render/` e o script de arte mudam; os alvos de clique ficam como estão | 7 |

## External behavior

None - nenhum terceiro é tocado

## Shape

O script gera um arquivo por corpo, com as partes sobre um esqueleto só, e uma imagem única com as cores de todos.
O cliente costura as partes de cada pessoa em uma malha.

1. in: pacotes da publicação `art-packs` -> `scripts/assets/people.ts` (new) - corta, reduz, junta as cores
2. `apps/client/src/render/people.ts` (new) - nomes das partes, limites, aparência que sai do id
3. `apps/client/src/render/characters.ts` (exists) - costura e move cada pessoa
4. `apps/client/src/render/stage.ts` (exists) - põe cada um no mundo, como hoje
5. out: a cena desenhada; com `?debug`, a página conta como cada um é

```mermaid
flowchart LR
    P[1. people.ts do script] --> F[(male, female, moves, people.webp)]
    F --> C[3. characters.ts]
    R[2. people.ts do cliente] --> P
    R --> C
    C --> S[4. stage.ts] --> O[5. cena]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | none |
| shared code | as poses ganham nomes do jogo (`run`, `strike`) no lugar dos nomes de um pacote - callers: `apps/client/src/render/stage.ts` |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - tudo aqui é desenho; reverter o pull request desfaz

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-27, uma pessoa de corpo adulto no mundo (P1)

**Acceptance Criteria**

1. The art script SHALL recusar parte que não chegue ao seu limite, e toda combinação de corpo, cabelo ou capuz, e traje SHALL ficar em até 6 mil triângulos
2. The body of each person SHALL custar uma chamada de desenho; WHILE 100 pessoas estão à vista the scene SHALL ficar em até 400 chamadas e 1 milhão de triângulos
3. WHEN alguém anda, golpeia armado ou desarmado, apanha, minera, forja, cozinha ou morre THEN o corpo SHALL fazer a pose correspondente, e SHALL ficar parado quando nada disso acontece
4. The same person SHALL ter o mesmo corpo, cabelo, pele e cor de roupa em toda tela, tirados do id
5. WHERE há arma, escudo ou ferramenta the object SHALL seguir preso à mão
6. WHEN alguém morre THEN o corpo SHALL ficar caído até acordar
7. The clicks, os nomes e as barras de vida SHALL funcionar como antes

## Out of scope

| Excluded | Why |
| --- | --- |
| elmo e couraça no corpo | fatia Outfit |
| escolher a aparência | fatia Appearance |
| corpo novo para os afogados | fatia Monster; até lá usam o esqueleto antigo |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| cor da roupa comum | três cores do pacote, tirada do id | uma multidão da mesma cor parece um exército | n |
| dedos | fecham juntos, em um osso só por falange | cada osso custa em todo quadro, e ninguém vê os dedos | n |
| minerar e forjar | o golpe de machado do pacote | é mais próximo do trabalho do que o golpe de espada | n |

**Open questions:** as três premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-27 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Character, D9, D10, D14 e D15
- Linear, TDD cea13468 - binding - seções 4.3, 4.4, 8, 9 e 11
