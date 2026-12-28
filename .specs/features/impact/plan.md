# Impact

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at 8a51ba9
**Fix pass:** done - os 3 achados, pela raiz: o golpe entra na fila com quem bateu e quem apanhou como estavam ao ser ouvido, então aparece mesmo que o alvo já tenha saído (1), as faíscas sabem de onde veio (3), e quem morreu e acordou na vila entre dois quadros vê o golpe onde está a câmera (2). Das notas, também: segundo golpe durante o clarão, e o peso da letra do aviso de erro
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: são efeitos desenhados no cliente

## Problem

Acertar um inimigo muda um número e mais nada: o corpo atingido não reage além de um gesto curto, e bater,
apanhar e errar se parecem. Subir de nível e coletar só aparecem em texto no canto. Evidência: Design Doc de
Direção de arte, resumo, item 4 ("Golpe com peso"), e fatia Impact.

Quando isto for entregue, a pessoa sente o golpe sem ler nada: o corpo clareia, saltam faíscas, o número salta
e, quando é com ela, a imagem treme de leve.

## Must never

Lista do agente, a partir de D9, D10 e D11; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| tremor para quem pediu movimento reduzido ao sistema | a preferência é lida a cada golpe, na mesma regra que decide o tremor | 4 |
| o tremor desviar um clique, ou os nomes tremerem | a câmera é deslocada só no instante de desenhar, e volta | 5 |
| um golpe não aparecer porque a página é lenta | o que já está em cena envelhece antes de o golpe novo entrar; todo golpe aparece em pelo menos um quadro | 6 |
| luta de muita gente estourar o teto da cena | uma malha de partículas para todas, com número fixo; as mais velhas cedem | 7 |

## External behavior

None - nenhum terceiro é tocado

## Shape

Reusa a fila de golpes (`WorldState.hits`) que o palco já esvazia, e o aviso de número que já flutua. O que cada
golpe provoca é decidido em uma função pura, e a vida das partículas em uma classe sem tela, ambas alcançadas
pelo `vitest`.

1. in: mensagem do servidor -> `apps/client/src/world-state.ts` (exists) - enfileira golpes, e agora também brilhos
2. `apps/client/src/render/stage.ts` (exists) - esvazia as filas uma vez por quadro
3. regra do impacto (new) - do golpe, diz o clarão, as faíscas e o tremor
4. partículas (new) - nascem, caem e somem, com teto
5. `apps/client/src/render/characters.ts` (exists) - clareia o corpo e o devolve à cor
6. out: a cena desenhada, e a página com `?debug` conta o que já aconteceu

```mermaid
flowchart LR
    W[1. world-state.ts] --> S[2. render/stage.ts]
    S --> R[3. regra do impacto]
    R --> P[4. particulas]
    R --> C[5. render/characters.ts]
    P & C --> O[6. cena]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | o painel de ganhos segue lendo `gains`; o palco lê uma fila própria, para que um não esvazie a do outro |
| shared code | `Character` ganha o clarão - callers (`grep -rn "characters.ts"`): `apps/client/src/render/stage.ts` |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - tudo aqui é desenho; reverter o pull request desfaz

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-34, o golpe se sente (P1)

Do golpe que o servidor conta ao que se vê.

**Acceptance Criteria**

1. WHEN um golpe acerta THEN o corpo atingido SHALL clarear por cerca de um quinto de segundo, faíscas SHALL saltar dele para longe de quem bateu, e o número do dano SHALL saltar em destaque
2. WHEN um golpe erra THEN nada SHALL clarear, faiscar nem tremer, e o aviso de erro de hoje SHALL aparecer
3. WHEN quem joga acerta ou é atingido THEN a imagem SHALL tremer de leve por cerca de um quinto de segundo; golpe entre outros SHALL não tremer
4. WHERE o sistema pede movimento reduzido the scene SHALL não tremer, e o número SHALL aparecer sem saltar
5. WHILE a imagem treme, um clique SHALL cair onde cairia sem o tremor, e os nomes SHALL ficar parados
6. IF a página desenha poucos quadros por segundo THEN todo golpe que acerta SHALL aparecer em pelo menos um quadro, inclusive o que mata e o de quem acabou de entrar na vista
7. The particles SHALL ser desenhadas em uma chamada, no máximo 256 ao mesmo tempo, cedendo as mais velhas

### S2: OPE-34, o ganho brilha (P2)

Coleta e nível também se veem no mundo.

**Acceptance Criteria**

8. WHEN quem joga coleta algo THEN um brilho curto SHALL subir de seu personagem, e WHEN sobe de nível em qualquer habilidade THEN um brilho maior SHALL subir; experiência de luta que não muda o nível SHALL não brilhar

## Out of scope

| Excluded | Why |
| --- | --- |
| brilho sobre outras pessoas | o servidor não conta a ninguém o ganho dos outros, e o protocolo não muda nesta fatia |
| som do golpe | fatia Sound |
| sangue | o tom do jogo não pede, e muda a classificação de idade |

## Assumptions

O default do Design Doc (brilho curto com as mesmas partículas) foi aprovado com ele. As linhas abaixo são do
agente, pela regra "tome a mais fácil de reverter"; por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| golpe que erra e envolve quem joga | não treme | errar tem de se distinguir de acertar | n |
| cozinhar e forjar | não brilham, salvo ao subir de nível | o Design Doc fala em coleta | n |

**Open questions:** as duas premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-34 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Impact, D9, D10 e D11
- Linear, TDD cea13468 - binding - seções 4.2, 8, 9 e 11
