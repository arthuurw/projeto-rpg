# Interface

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at 9ca9123
**Fix pass:** done - o achado: o verde da barra de vida escureceu até o número se ler, e o teste de contraste passou a medi-lo. Das notas, também: botão de rádio na cor do tema
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: são folha de estilo e desenhos

## Problem

Os painéis são caixas azuis lisas com letra de sistema, a tela de entrada é uma caixa em fundo vazio, e os ícones
são desenhos chapados. Nada ali diz que é um jogo, muito menos qual. Evidência: Design Doc de Direção de arte,
"Escopo" e fatia Interface; capturas da `main` em 5003196.

Quando isto for entregue, tudo o que se lê e se clica parece feito no porto do jogo: madeira e ferro em volta,
pergaminho onde se lê, e itens com volume.

## Must never

Lista do agente, a partir de D14 e do Design Doc; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| parecer cópia de outro jogo | desenhos próprios, os ícones por script e a moldura e a paisagem escritas à mão, e a disposição é a que já existia; semelhança conferida antes de integrar | 7, 8 |
| quebrar o que já se faz nas telas | nenhum id, ordem ou função muda; os testes de navegador passam sem alteração | 6 |
| texto ilegível sobre madeira ou pergaminho | teste mede o contraste do texto em cada tela | 5 |
| a letra depender de arquivo com outra licença | só letras do próprio sistema | 4 |

## External behavior

None - nenhum terceiro é tocado

## Shape

Reusa a página como está: só a folha de estilo e os desenhos mudam. O gerador dos ícones entra no script de arte.
Não há regra de jogo aqui; o que se verifica (contraste, presença de cada ícone, telas) é lido pelos testes.

1. in: formas e materiais -> `scripts/assets/build.ts` (exists) - desenha os 37 ícones
2. moldura e paisagem (new) - dois desenhos próprios em `apps/client/src/assets`
3. `apps/client/src/style.css` (exists) - veste painéis, janelas, chat, entrada e página de opinião
4. out: `apps/client/index.html` (exists), sem mudança

```mermaid
flowchart LR
    B[1. scripts/assets/build.ts] --> I[icones]
    I --> P[4. index.html]
    F[2. moldura e paisagem] --> S[3. style.css]
    S --> P
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | os ícones também aparecem no chão do mundo (`render/ground-items.ts`), com o mesmo nome e tamanho |
| shared code | `style.css` serve também a `opiniao.html` - callers (`grep -rn "style.css"`): `apps/client/src/main.ts`, `apps/client/src/opiniao.ts` |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - reverter o pull request desfaz

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-36, painéis e janelas com moldura (P1)

Tudo o que se abre no jogo.

**Acceptance Criteria**

1. The panels, janelas (loja, banco, forja, fogão, conversa, troca), menu, aviso e opinião SHALL ter moldura de madeira escura com cantos de ferro
2. The text que se lê com calma (habilidades, diário, conversa da missão, ofertas da troca) SHALL ficar sobre pergaminho, com letra escura
3. WHEN alguém escolhe entre opções (abas, estilo de luta, quantidade) THEN a escolhida SHALL se distinguir das outras pela cor, e a ação principal SHALL se distinguir da secundária
4. The interface SHALL usar letra serifada do próprio sistema, sem arquivo de fonte
5. The text de cada tela SHALL ter contraste de ao menos 4,5 para 1 com o fundo dele
6. The page SHALL manter id, ordem e função de cada elemento: os testes de navegador que já existiam passam sem mudar

### S2: OPE-36, itens com volume (P1)

O que se carrega.

**Acceptance Criteria**

7. The 37 ícones SHALL ser redesenhados com luz, volume e sombra, por script, e cobre, ferro e aço de maré SHALL ter a mesma forma e cores diferentes

### S3: OPE-36, a entrada (P2)

A primeira coisa que alguém vê.

**Acceptance Criteria**

8. The login, a criação de personagem e a página de opinião SHALL aparecer diante de uma paisagem do porto, desenhada para este projeto, que cobre a janela em qualquer tamanho

## Out of scope

| Excluded | Why |
| --- | --- |
| mudar a disposição das telas | Design Doc: é a de hoje |
| minimapa redesenhado | mantém as cores (fatia Terrain); ganha só a moldura |
| escolha de aparência na criação | fatia Appearance |

## Assumptions

Os três defaults do Design Doc (madeira, ferro e pergaminho; serifada do sistema; ícones refeitos) foram aprovados
com ele. As linhas abaixo são do agente, pela regra "tome a mais fácil de reverter"; por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| largura do painel da direita | 192 pixels, 14 a mais | cabe a moldura sem encolher os espaços da mochila | n |
| paisagem da entrada | o farol do porto ao entardecer | é o cenário da missão, e a luz do marco | n |
| esboço das telas | não houve; a disposição é a que já existia | o Design Doc a mantém | n |

**Open questions:** as três premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-36 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Interface, D14 e D15
- Linear, TDD cea13468 - binding - seções 4.2, 7 e 8
