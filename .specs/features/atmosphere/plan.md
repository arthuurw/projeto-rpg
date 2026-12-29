# Atmosphere

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** OPE-37 (S2), defeito aberto a pedido do dono em 2026-12-29: "sem mudar a cara que o dono aprovou"
**Review:** sent at 66e0901; S2 sent at bb4e444
**Fix pass:** done - S2: a leitura única da sombra virou quatro em pontos fixos, e o afastamento pela normal foi de 0,05 para 0,12, o que tira as riscas das copas. S1: o achado: a barra de vida ganhou contorno próprio. Das notas: a calça bege ficou acinzentada, porque ao sol parecia perna nua. Fica para o dono: esta máquina, sem placa de vídeo, leva mais tempo por quadro do que antes das duas fatias, sobretudo com a câmera baixa (375 contra 215 ms)
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: é luz

## Problem

A luz é de meio-dia, igual em toda parte, e achata a textura que o mundo acabou de ganhar. Evidência: Design Doc de
Direção de arte, resumo, item 3, e fatia Atmosphere.

Quando isto for entregue, é fim de tarde: sol baixo e quente, sombras compridas e azuladas, e névoa com cor.

## Must never

Lista do agente, a partir de D10 e D11; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| a tela inteira ser pintada duas vezes | o ajuste de tom é feito em cada material, na única passada | 3 |
| a sombra do cenário ser desenhada a cada quadro | ligada uma vez, sem atualização automática | 2 |
| nome ou barra de vida sumir no fundo mais escuro | são da página, com contorno próprio, e não passam pela luz | 4 |

## External behavior

None - nenhum terceiro é tocado

## Shape

1. in: `apps/client/src/render/stage.ts` (exists) - pede a luz ao montar a cena
2. `apps/client/src/render/atmosphere.ts` (new) - sol, céu, névoa, sombra e tom
3. out: a cena; `apps/client/src/render/portrait.ts` (exists) usa o mesmo tom, para a pessoa ser a mesma no mundo

```mermaid
flowchart LR
    S[1. stage.ts] --> A[2. atmosphere.ts] --> O[3. cena e retrato]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | none |
| shared code | none - a luz sai de dentro de `stage.ts` |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - reverter o pull request desfaz tudo

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-33, fim de tarde (P1)

**Acceptance Criteria**

1. The light SHALL ser a de um fim de tarde fixo: sol baixo a oeste, mais quente que o céu, e sombra que alcança o mapa inteiro
2. The shadow do cenário SHALL ser desenhada uma vez; as pessoas e os monstros SHALL seguir com a mancha sob os pés
3. The picture SHALL sair em uma passada, e a cena com 100 pessoas SHALL ficar em até 400 chamadas e 1 milhão de triângulos
4. The names e as barras de vida SHALL continuar legíveis, na sombra e na névoa
5. IF a máquina é lenta THEN a resolução SHALL cair como hoje, e a luz SHALL não mudar
6. The far end do mundo SHALL se desfazer na névoa antes de a câmera deixar de desenhar, e o que está perto SHALL ficar nítido

### S2: OPE-37, leve também sem placa de vídeo (P1)

**Acceptance Criteria**

7. The time por quadro na praça e na floresta, sem placa de vídeo, SHALL ficar mais perto do de antes do cenário e da luz (`e7ff97b`) do que do de `c7891a5`
8. The picture SHALL seguir com a mesma cara: mesmas copas, mesmas sombras e nos mesmos lugares, mesmas cores

| Praça e floresta, 900 x 700, ms por quadro | `e7ff97b` | `c7891a5` | com S2 |
| --- | --- | --- | --- |
| praça, câmera inicial | 97 | 117 | 97 |
| praça, câmera baixa | 121 | 203 | 150 |
| floresta, câmera baixa | 106 | 235 | 163 |

O que ainda separa os dois lados é a copa com textura, desenhada dos dois lados. Desenhá-la de um lado só devolvia os
valores antigos, mas abria buracos nas árvores: ficou de fora.

## Out of scope

| Excluded | Why |
| --- | --- |
| dia e noite, clima | luz fixa basta para a cara (Design Doc) |
| sombra real de pessoas | redesenhar 100 corpos por quadro estoura D10 |

## Assumptions

O horário e a sombra das pessoas foram aprovados com o Design Doc. A linha abaixo é do agente.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| lado do sol | oeste, sobre o mar | a vila fica a leste dele, e a sombra cai para dentro da terra | n |

**Open questions:** a premissa acima - decidida pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - o go-live segue à espera da medição de quadros por segundo em notebook simples, pendente com o dono

## Sources

- Linear OPE-33 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Atmosphere, D10 e D11
- Linear, TDD cea13468 - binding - seções 9 e 11
