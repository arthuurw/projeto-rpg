# Quest

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD (seção 16, 2026-12-26) ao `plan.md`
**Settled mid-build:** none
**Review:** sent at feb082a
**Fix pass:** done - os 2 achados corrigidos em 242f67f, com o teste do diário e o do navegador cobrindo os dois; das notas, só o texto da sardinha
**Break the plan:** round 1 - critical: 0 - high: 1 - quem gastou os vinténs ou perdeu a ferramenta ficava sem próximo passo: o diário lista as ferramentas e, sem dinheiro para elas, ensina a colher e vender algas (3, 11)

## Problem

Quem chega hoje cai na praça com 25 vinténs e nenhuma pista: mina, bigorna, cais, forno e charco existem, mas
nada diz que existem nem em que ordem servem. O convidado do alfa que não entende o ciclo não volta.
Evidência: Design Doc, fatia Quest ("leva o novato por um ciclo completo") e o alvo do alfa.

Quando isto for entregue, a pessoa conversa com Quitéria na praça, aceita "A Última Candeia" e, passo a passo,
forja, pesca, cozinha e luta, sempre sabendo o próximo passo, até a recompensa.

## Must never

Lista proposta pelo agente, a partir de D5 e D8; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| recompensa recebida duas vezes | etapa, itens e experiência no mesmo personagem, gravados na mesma transação e versão; a etapa final não tem saída | 8, 9 |
| item entregue sem avançar, ou avanço sem entregar | os dois mudam juntos no mesmo tick, ou nada muda | 5, 9 |
| missão presa sem saída, ou pessoa sem saber como seguir | cada etapa aceita o item feito de novo; a de luta conta só o que falta; sem ferramenta e sem vinténs, o diário ensina a colher algas, que não pedem nada | 3, 6, 7, 11 |
| progresso perdido por uma versão que não conhece a missão ou a etapa | a etapa é texto; linha desconhecida não é tocada, e etapa desconhecida aparece como está, sem avançar | 10 |

## External behavior

None - nenhum terceiro novo é tocado; o PostgreSQL é usado como em Skills.

## Shape

Reusa a janela de balcão (`use` e `window`), as ações que envolvem só a pessoa e o jogo (AD-019), o
livro-razão e a gravação inteira do personagem. A missão é dado em `packages/content`; as regras a leem e não
sabem o nome dela. Regra testada em `packages/rules`, com `conservation.test.ts`; gravação em `apps/server`.

1. a pessoa clica em Quitéria -> `apps/client` (exists) - envia `use` e abre a conversa
2. a pessoa aceita ou entrega -> `apps/client` (exists) - envia `quest`
3. `apps/server` (exists) - valida com `packages/protocol` (exists) e entrega ao tick
4. `packages/rules` (exists) - confere janela, etapa, itens e espaço, e muda tudo de uma vez
5. `apps/server` (exists) - grava `quest_progress` (door 1) junto do personagem
6. out: `you.quests` só para a pessoa; o diário e a marca sobre Quitéria saem disso

```mermaid
sequenceDiagram
    participant C as apps/client
    participant S as apps/server
    participant P as packages/protocol
    participant R as packages/rules
    C->>S: 1. falar com Quiteria
    C->>S: 2. aceitar ou entregar
    S->>P: 3. valida
    S->>R: 3. tick
    R->>R: 4. itens, etapa, recompensa
    S->>S: 5. grava com o personagem
    S-->>C: 6. diario
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `Snapshot` ganha `quests`; balcão ganha o tipo `giver`, que é gente parada |
| stored data | `006-quest.sql` cria `quest_progress`; sem linha é missão não aceita, então nada a preencher |
| shared code | `writeCharacters`, `loadCharacter` e `createPlayer` levam as missões - callers (`grep -rn "Snapshot\|createPlayer"`): `packages/rules/src/player.ts`, `packages/rules/src/world.ts`, `apps/server/src/db/characters.ts`, `apps/server/src/game.ts`, testes |
| shared code | morte de monstro avisa quem o derrotou - callers (`grep -rn "leaveLoot"`): `packages/rules/src/world.ts` |
| readers | a tela ganha uma terceira aba |

```mermaid
erDiagram
    character ||--o{ quest_progress : "avanca"
```

New: `quest_progress` e sua relação. One-way constraints: personagem + missão únicos (door 1).

```mermaid
stateDiagram-v2
    [*] --> Oferecida
    Oferecida --> Lanterna : aceita
    Lanterna --> Prato : entrega a lanterna, ganha 10 vintens
    Prato --> Coragem : entrega o prato quente
    Coragem --> Coragem : derrota um grumete, ate 3
    Coragem --> Concluida : volta com 3 e com espaco
    Concluida --> [*]
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `WS /ws` | `intent` ganha `quest` | `you.quests`; `rejected` ganha `not_yet` | `101`, `401`, `403`, `429` | dono da sessão; sem sessão `401`, de outra origem `403` |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| estrutura do banco | `quest_progress(character_id, quest, step text, count int >= 0)`, chave em personagem + missão; `step = 'done'` é concluída | etapa como número - inserir uma etapa depois mudaria o sentido das gravadas (D5) |
| conteúdo | `quests.json` com `last_lamp` e etapas `lantern`, `meal`, `courage`; itens `lantern` e `keeper_hood`; receita `lantern`; pessoa `quiteria` no mapa | - |
| motivo no livro-razão | `quest`, da pessoa para o jogo na entrega e do jogo para a pessoa na recompensa | - |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-15, completar "A Última Candeia" (P1)

Da marca sobre Quitéria à recompensa na mochila.

**Acceptance Criteria**

1. The world SHALL ter Quitéria na praça, à vista de quem nasce, com uma marca sobre ela enquanto houver missão a aceitar ou entrega a fazer
2. WHEN alguém clica nela THEN SHALL ir até lá e abrir a conversa, com o que ela diz naquela etapa; aceitar SHALL ser escolha, e fechar SHALL deixar tudo como está
3. WHEN alguém aceita THEN SHALL começar a etapa da lanterna, e o diário SHALL mostrar o próximo passo, com lugar, ferramenta e quantidade, e o que já se tem; IF falta ferramenta e os vinténs não a pagam THEN o diário SHALL dizer como ganhá-los
4. The page SHALL ter um diário com a missão, a etapa e o quanto falta, também depois de sair e voltar outro dia
5. WHEN alguém entrega o que a etapa pede THEN o item SHALL sair da mochila, a etapa SHALL avançar e o que ela dá SHALL entrar, tudo no mesmo tick, com linhas `quest`; IF falta algo THEN SHALL recusar com `not_yet`, sem mudar nada
6. IF alguém perde ou vende a lanterna ou o prato antes de entregar THEN SHALL poder fazer outro e entregar
7. WHILE a etapa é a de coragem, WHEN a pessoa derrota um Grumete Afogado THEN a contagem SHALL subir, até 3; derrotas de antes SHALL não contar, e morrer SHALL não zerar
8. WHEN alguém conclui THEN SHALL receber vinténs, capuz e experiência uma única vez; IF não há espaço THEN SHALL recusar com `inventory_full`, a missão SHALL esperar, e a page SHALL dizer para liberar espaço
9. The database SHALL gravar etapa, contagem, itens e experiência na mesma transação; IF o servidor cair em volta da entrega ou da conclusão THEN os três SHALL voltar juntos, e the audit SHALL conferir
10. IF a versão não conhece a missão ou a etapa gravada THEN o personagem SHALL entrar, a linha SHALL continuar no banco como estava, e o diário SHALL não quebrar
11. The starter kit SHALL bastar para a missão inteira sem vender o que não seja feito no caminho, provado por uma partida simulada com as regras e o mapa reais, também para quem começa sem vintém e sem ferramenta
12. The texts SHALL existir em português e inglês, próprios deste mundo

## Out of scope

| Excluded | Why |
| --- | --- |
| outras missões, escolhas de diálogo, pré-requisitos | o MVP tem uma missão; o formato aceita mais |
| mudar o farol no mundo ao concluir | o mundo é um só para todos |
| guia no minimapa | o diário já diz lugar e direção |

## Assumptions

Decididas pelo agente, sem pergunta ao dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a
mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| onde ela fica | na praça, não no farol | o novato precisa vê-la ao chegar; a fala explica por que ela desceu | n |
| prova de coragem | derrotar 3 Grumetes Afogados | é o monstro que não ataca primeiro | n |
| recompensa | 100 vinténs, Capuz da Faroleira (proteção 2, sem nível) e 200 de experiência em Forja, Culinária e Vida | ajuda sem pular o primeiro equipamento | n |
| 10 vinténs ao entregar a lanterna | sim | picareta e martelo gastam 21 dos 25; a linha de pesca custa 9 | n |

**Open questions:** as quatro premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-15 - binding - título e linha da issue
- Linear, Design Doc 18c80772 - binding - fatia Quest, D5, D6 e D8
- Linear, TDD f43294c2 - binding - seções 4.6 e 8
