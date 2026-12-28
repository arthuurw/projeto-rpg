# Terrain

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at 1114a75
**Fix pass:** done - os 3 achados: a água volta a aparecer nos quadrados entre a praia e o leito seco, com teste que conta os 27 (1); nada nasce até 2 quadrados de construção (2); a margem é lida com o dobro de pontos, é irregular e a espuma virou linha (3). O chão desenhado passou a ser outra malha: a que recebe clique é a de antes, invisível
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: o chão é desenho no cliente

## Problem

O chão é uma grade de quadrados de cor chapada, com degrau seco entre grama, areia e caminho, e o mar é um
plano azul parado. É metade do que se vê na tela, e o dono o vê como desenho, não como RPG. Evidência: Design
Doc de Direção de arte, "Resumo" e "Contexto e problema"; captura da praça em `main` f97b291.

Quando isto for entregue, cada tipo de chão tem matéria própria, um se mistura no outro na borda, o mar ondula
e clareia na margem, e tudo se pisa e se clica no mesmo lugar de antes.

## Must never

Lista do agente, a partir de D9, D10 e D11; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| alguém pisar mais alto ou mais baixo do que hoje, ou o clique cair em outro quadrado | a malha que recebe clique e `heightAt` saem da mesma conta de altura, que não muda; a malha desenhada é outra, igual a ela onde se anda, e o que ondula existe só no desenho | 3, 4 |
| detalhe do chão roubar clique de item, monstro ou quadrado | tufos e pedrinhas ficam fora de `ground` | 9 |
| a cena passar de 400 chamadas ou 1 milhão de triângulos | dois lotes de detalhe, com teto de peças, só perto da câmera | 8, 10 |
| pintar a tela duas vezes | textura, mistura e água se resolvem no material de cada malha, sem passada nova | 10 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| as texturas do ambientCG são CC0 e podem ser redistribuídas | doc | https://docs.ambientcg.com/license/ - "Creative Commons CC0 1.0 Universal License", lido em 2026-12-28 |

## Shape

Reusa a conta de altura, a paleta e o ruído de `terrain.ts`, e o caminho da arte de `scripts/assets/build.ts`.
As regras (que textura cada quadrado leva, a que distância da margem está a água, onde nasce cada detalhe)
ficam em funções puras de `apps/client/src/render`, que o `vitest` alcança; o material só as desenha.

1. in: texturas CC0 -> `scripts/assets/build.ts` (exists) - reduz a 512, embute relevo e sombra, aproxima da paleta e junta em um arquivo
2. `apps/client/src/render/terrain.ts` (exists) - monta a malha de hoje e diz ao material o tipo de cada quadrado
3. material do chão (new) - mistura os quatro quadrados em volta de cada ponto
4. material da água (new) - ondula e clareia conforme a profundidade
5. detalhe do chão (new) - tufos e pedrinhas em volta de quem joga
6. out: `apps/client/src/render/stage.ts` (exists) desenha, e a página com `?debug` conta o que está no chão

```mermaid
flowchart LR
    T[texturas CC0] -->|1| B[scripts/assets/build.ts]
    B --> R[2. render/terrain.ts]
    M[(map.json)] --> R
    R --> G[3. material do chao]
    R --> W[4. material da agua]
    R --> D[5. detalhe do chao]
    G & W & D --> S[6. render/stage.ts]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | o minimapa lê `terrainColor`, que não muda |
| shared code | `createTerrain` passa a receber as texturas e a ser atualizada a cada quadro - callers (`grep -rn "createTerrain"`): `apps/client/src/render/stage.ts` |
| shared code | `sendFile` passa a dizer o tipo de `.webp` - callers (`grep -rn "sendFile"`): `apps/server/src/server.ts` |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - tudo aqui é desenho e arquivo com nome derivado do conteúdo; reverter o pull request desfaz

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-32, o chão tem matéria (P1)

Do acervo à tela.

**Acceptance Criteria**

1. The script de arte SHALL gerar um só arquivo com uma textura de 512 por 512 para cada tipo de chão, com linha em `CREDITS.md`, e SHALL falhar se faltar uma
2. The ground SHALL mostrar em cada quadrado a textura do tipo dele, e no encontro de dois tipos as duas SHALL se misturar ao longo de meio quadrado para cada lado, com borda irregular
   - centro de um quadrado cercado do mesmo tipo → uma textura só; borda entre grama e areia → metade de cada
3. The height SHALL ser a de hoje em todo ponto do mapa
   - praia → -0,12; praça → 0; cais → 0,12
4. WHEN alguém clica no chão, na água ou no cais THEN o quadrado escolhido SHALL ser o mesmo de hoje
5. The minimap SHALL manter as cores de hoje

### S2: OPE-32, a água se move (P1)

O mar deixa de ser um plano parado.

**Acceptance Criteria**

6. The water SHALL ondular com o tempo e clarear onde é rasa, com espuma na margem, sem reflexo
   - profundidade zero → margem; fora do mapa → mar fundo
7. WHILE a página está escondida a água SHALL parar, e SHALL continuar de onde estava, sem salto, quando ela voltar

### S3: OPE-32, há coisas no chão (P2)

Tufos e pedrinhas perto de quem joga.

**Acceptance Criteria**

8. The ground SHALL ter tufos na grama e pedrinhas em areia, terra e lama, sempre nos mesmos lugares, só até 16 quadrados de quem joga, encolhendo até sumir na borda desse alcance
9. The detail SHALL não receber clique, e SHALL não nascer sob construção, no caminho nem no cais
10. The scene SHALL seguir em até 400 chamadas e 1 milhão de triângulos com 100 pessoas à vista, e a primeira carga abaixo de 30 MB

## Out of scope

| Excluded | Why |
| --- | --- |
| luz, névoa e cor do céu | fatia Atmosphere |
| árvores, pedras e construções | fatia Scenery |
| reflexo e refração na água | D11 |
| medir quadros por segundo | sem placa de vídeo aqui; medição do dono |

## Assumptions

Os dois defaults do Design Doc (acervo CC0 a 512, detalhe em lote só perto) foram aprovados com ele. As linhas
abaixo são do agente, pela regra "tome a mais fácil de reverter"; por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| acervo | ambientCG, um autor só | CC0 declarado, e as texturas combinam entre si | n |
| paleta | cada textura é puxada para a cor que o terreno já tem | o minimapa continua dizendo a verdade, e a arte antiga não destoa enquanto a nova não chega | n |
| guarda dos originais | endereço e resumo de cada arquivo no script, sem anexar à publicação `art-packs` | o acervo baixa sem navegador, e a publicação continua sendo só o que o dono entrega | n |

**Open questions:** as três premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-32 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Terrain, D9, D10, D11 e D15
- Linear, TDD cea13468 - binding - seções 4.2, 4.3, 8 e 11
