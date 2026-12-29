# Scenery

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at 66e0901
**Fix pass:** done - os 4 achados: telhados mais baixos, e o teste compara cada construção com a altura da antiga (1), o clique atravessa o vão das folhas (2), cada cristal é posto na face da pedra (3), chaminés acima do telhado (4). Das notas: os arquivos entram no lugar juntos, e capela, mina e barraca foram acertadas. Depois da revisão, o CI achou mais um: o clique que passa entre a mureta e o telhado do poço mandava a pessoa dar a volta; agora vale o lado de quem olha
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: é arte e desenho no cliente

## Problem

A vila, as árvores e as pedras são modelos de brinquedo, de cor chapada, ao lado de pessoas adultas e de um chão com
textura. Evidência: Design Doc de Direção de arte, resumo, item 3 ("Mundo com matéria"), e fatia Scenery.

Quando isto for entregue, as construções, as árvores, as pedras e os objetos têm textura e proporção de gente, nos
mesmos lugares.

## Must never

Lista do agente, a partir de D9, D10, D14 e D15; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| uma parede ocupar um quadrado onde se anda | um teste mede cada modelo no lugar em que o mapa o põe | 1 |
| o cenário comer o que a multidão precisa do teto | o script reduz, e um teste soma o mapa inteiro | 4 |
| uma construção esconder quem anda atrás dela mais do que hoje | um teste limita a altura de cada uma perto da antiga | 2 |
| balcão, bigorna ou forno mudar de lugar | `map.json` não muda, e os alvos de clique também não | 3 |

## External behavior

None - nenhum terceiro é tocado

## Shape

O pacote de vila traz peças de 2 por 3 metros. Uma lista em texto diz como cada construção nasce delas. As figuras do
pacote se repetem sobre as peças, então não cabem em uma imagem só: cada uma é uma camada, e cada canto da malha diz de
qual camada tira a cor. Assim, uma construção inteira é um desenho.

1. in: `scripts/assets/village.ts` (new) - as peças de cada modelo do mapa
2. `scripts/assets/scenery.ts` (new) - lê os pacotes, monta, reduz e grava
3. `apps/client/src/render/matter.ts` (new) - as matérias, na ordem das camadas
4. `apps/client/src/render/scenery.ts` (exists) - uma malha em lote por modelo, com sombra vazada nas folhas
5. out: `apps/client/src/render/workplaces.ts` (exists) e `apps/client/src/render/stage.ts` (exists) - veios, bigorna, forno e lápide saem do mesmo arquivo

```mermaid
flowchart LR
    V[1. village.ts] --> B[2. scenery.ts do script]
    M[3. matter.ts] --> B
    B --> F[(scenery.glb e scenery.webp)]
    F --> S[4. scenery.ts do cliente] --> W[5. workplaces e stage]
    M --> S
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | none |
| shared code | a leitura de camadas do chão vira `layers.ts`, usada também aqui; `scripts/assets/models.ts` vira `gear.ts` |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - reverter o pull request desfaz tudo

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-31, a vila nova nos mesmos lugares (P1)

**Acceptance Criteria**

1. The outline de cada construção e objeto que bloqueia SHALL caber na área que o mapa bloqueia, até a altura da cabeça de quem passa; das árvores, vale o tronco. Acima da cabeça, o beiral SHALL avançar menos de um quadrado
2. The height de cada construção SHALL ficar perto da antiga
3. The banco, a loja, a bigorna, o forno e os veios SHALL continuar acessíveis pelos mesmos quadrados, e um clique em uma construção SHALL levar até ela
4. The trees, pedras e plantas SHALL ser desenhadas em lote, uma chamada por modelo; o mapa inteiro SHALL ficar em até 200 mil triângulos, e a cena com 100 pessoas em até 400 chamadas e 1 milhão
5. The planta de água SHALL continuar sem bloquear
6. Every model citado em `map.json` SHALL existir na arte, e nenhum a mais
7. The first load SHALL ficar em até 30 MB
8. The art script SHALL gerar tudo a partir dos dois pacotes, e não gravar nada se algo falhar

## Out of scope

| Excluded | Why |
| --- | --- |
| interior de construções, áreas novas | o marco troca a pele, não o mundo (Design Doc) |
| luz e névoa | fatia Atmosphere |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| "contorno do modelo" | até 1,9 metro, com folga de 15 centímetros; acima disso, só o beiral, menos de um quadrado | é o que atravessaria quem anda; telhado com beiral é o que dá cara de casa, e o antigo também passava | n |
| janelas | acesas por dentro | combinam com o fim de tarde da fatia seguinte | n |
| poço, barraca, barril, saco, forno, lápide | montados com formas simples e as matérias do pacote, que não os traz | mantêm a unidade com a vila | n |
| copa das árvores | uma folha em cada três, maior | 108 árvores inteiras custariam 400 mil triângulos | n |

**Open questions:** as premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-31 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Scenery, D9, D10, D14 e D15
- Linear, TDD cea13468 - binding - seções 4.3, 5, 8 e 11
