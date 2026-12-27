# Combat

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD (seção 16, 2026-12-26) ao `plan.md`
**Settled mid-build:** none
**Review:** sent at 0c47300
**Fix pass:** done - os 15 minutos do túmulo contam da gravação (1); o tempo devolvido por queda do banco também vai para o banco (2); quem cai sem nada a perder fica um tick no chão e é avisado (3); dois testes de Session olhavam o movimento de qualquer um à vista e agora olham só o do próprio personagem
**Break the plan:** round 1 - critical: 1 - high: 2 - cada item do loot é uma mudança própria, porque o banco aceita uma só retirada por origem (8); o túmulo só abre com o dono em cima dele (19); prazo do túmulo para enquanto o banco não grava, e `seen_at` tem quem o atualize (23)

## Problem

Equipamento e comida existem, mas não servem para nada: nada ameaça, nada se perde e quatro habilidades
não têm como ser treinadas. O ciclo só fecha quando o que se produz é gasto lutando.
Evidência: Design Doc, "Um ciclo fechado" e fatia Combat; `.specs/features/skills/plan.md`, "Out of scope".

Quando isto for entregue, a pessoa enfrenta os afogados do Charco dos Náufragos, come para aguentar,
pega o que caiu e sobe de nível; se morrer, renasce na cidade e tem 15 minutos para buscar o resto.

## Must never

Lista proposta pelo agente, a partir de D1, D2, D3, D7 e D8; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| item ficar com o personagem e no túmulo, ou em nenhum dos dois | personagem e túmulo na mesma transação, com tudo travado no `Container` até a resposta; o túmulo só existe depois de gravado | 17, 18, 24 |
| túmulo aberto por outra pessoa, ou aberto duas vezes | só o dono recebe o id; o túmulo fica travado enquanto muda de mãos, e o que saiu dele vai na mesma transação | 19, 20 |
| escapar da morte saindo do jogo | quem perde a conexão em combate fica no mundo até ele acabar, com teto de 60 s; vida zero gravada é morte pendente, concluída ao voltar | 21, 22 |
| recuperar vida saindo e voltando | vida é gravada com o personagem e também na memória de quem está saindo | 22 |
| cliente modificado bater mais rápido, mais forte ou de longe | o cliente só diz o alvo; ritmo é do personagem e não da ordem; alcance, sorteio e dano no servidor, e o túmulo só abre em cima dele | 3, 5, 19 |
| túmulo vencer sem que o dono pudesse abri-lo | servidor desligado: o tempo desde `seen_at` é somado ao prazo ao subir, antes de ler os túmulos; banco fora do ar com o servidor de pé: o prazo não corre enquanto mudanças de dono são recusadas | 23 |

## External behavior

None - nenhum terceiro novo é tocado; o PostgreSQL é usado como em Inventory.

## Shape

Reusa o tick, `Change`, `Container`, a fila única de gravação, `readyAt` como modelo de ritmo do personagem e
o chão com exclusividade. As regras ficam em `packages/rules`, com sorteio entregue de fora: unidade,
`conservation.test.ts` e simulação; gravação e queda, contra PostgreSQL real em `apps/server`.

1. a pessoa clica em um monstro, em comida ou no próprio túmulo -> `apps/client` (exists) - envia `attack`, `eat`, `style` ou `open_grave`
2. `apps/server` (exists) - valida com `packages/protocol` (exists) e entrega ao tick
3. `packages/rules` (exists) - persegue o alvo, move os monstros, cura, depois resolve todos os golpes, depois as mortes
4. `packages/rules` (exists) - morte de monstro e de personagem viram `Change`
5. `apps/server` (exists) - grava vida e estilo com o personagem, e túmulo na mesma transação (door 1, 2)
6. out: `tick` com monstros, golpes ao redor e, só para o dono, vida e túmulos

```mermaid
sequenceDiagram
    participant C as apps/client
    participant S as apps/server
    participant P as packages/protocol
    participant R as packages/rules
    C->>S: 1. atacar
    S->>P: 2. valida
    S->>R: 3. movimento, cura, golpes
    R->>S: 4. morte vira mudanca de dono
    S->>S: 5. personagem + tumulo + livro-razao
    S-->>C: 6. golpes, vida, tumulo
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `Snapshot` ganha `health` e `style`; `Change` aceita não ter jogador (loot, túmulo vencido) e pode levar um túmulo |
| stored data | `004-combat.sql` acrescenta colunas com valor padrão e as tabelas de túmulo; vida nula é vida cheia, então nada a preencher |
| shared code | `writeCharacters` grava túmulos e sabe se uma mudança sem personagem valeu - callers (`grep -rn "writeCharacters\|settleChange\|drops"`): `apps/server/src/keeper.ts`, `apps/server/src/game.ts`, `packages/rules/src/world.ts`, testes |
| shared code | `audit` confere também túmulos - callers (`grep -rn "audit("`): `apps/server/src/operator.ts`, testes |
| state | sair em combate deixa de tirar o personagem na hora - callers (`grep -rn "abandon\|drained"`): `apps/server/src/game.ts`, `apps/server/src/server.ts` |
| stored data | `server_epoch.seen_at` é atualizado pelo `Writer` ao assumir, a cada 30 s e ao parar (`apps/server/src/db/graves.ts`, `apps/server/src/server.ts`) |
| readers | curva de experiência muda de escala; ninguém tem progresso real gravado |

```mermaid
erDiagram
    character ||--o{ grave : "deixa"
    grave ||--|{ grave_item : "guarda"
```

New: `grave` e `grave_item`. One-way constraints: túmulo é de um personagem só; item do túmulo tem quantidade positiva (door 1).

```mermaid
stateDiagram-v2
    [*] --> Vivo
    Vivo --> Lutando : golpe dado ou recebido
    Lutando --> Vivo : 10 s sem golpe
    Lutando --> Morto : vida zero
    Morto --> Vivo : morte gravada, renasce na cidade
    Morto --> Morto : gravacao recusada, tenta de novo
```

```mermaid
stateDiagram-v2
    [*] --> NoLugar
    NoLugar --> Lutando : atacado, ou viu alguem perto
    Lutando --> Voltando : alvo morreu, saiu ou foi longe demais
    Voltando --> NoLugar : chegou, vida cheia
    Lutando --> Morto : vida zero
    Morto --> NoLugar : tempo de volta
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `WS /ws` | `intent` ganha `attack`, `eat`, `style`, `open_grave` | entidade `monster`; `tick.hits`; `you.health`, `you.style`, `you.graves`; `rejected` ganha `in_combat`, `dead`, `not_hurt`, `cannot_eat` | `101`, `401`, `403`, `429` | dono da sessão; sem sessão `401`, de outra origem `403` |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| estrutura do banco | `grave(id uuid, character_id, x, y, died_at, expires_at)`, `grave_item(grave_id, position, item, quantity)`; `character.health` nulo = cheia, 0 = morte pendente; `character.combat_style`; `server_epoch.seen_at` | túmulo como lugar em `item_stack` - dois túmulos ativos não teriam prazo próprio |
| motivos no livro-razão | `loot`, `eat`, `death`, `reclaim`, `grave_expired`, e o dono `grave` | reusar `drop` - não distinguiria morte de descarte |
| conteúdo | `monsters.json`: `drowned_deckhand`, `drowned_sailor`, `drowned_bosun`; `spawns` no mapa; `heals` e bônus nos itens | - |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-11, vencer um monstro e pegar o loot (P1)

Do clique no monstro ao loot na mochila, comendo no caminho.

**Acceptance Criteria**

1. The world SHALL ter três tipos de afogados no Charco dos Náufragos, do mais fraco na borda ao mais forte no fundo, com nome e nível visíveis
2. WHEN alguém clica em um monstro THEN the server SHALL levá-lo até lá, seguindo o alvo se ele andar, e golpear ao ficar ao lado
3. The server SHALL golpear no ritmo da arma, com chance e dano calculados de nível, estilo e equipamento dos dois lados
   - 20 ordens de ataque em 20 ticks → não mais golpes que uma ordem só
4. WHILE um monstro está em combate com alguém, IF outra pessoa o ataca THEN the server SHALL recusar com `in_combat`
5. The server SHALL resolver todos os golpes do tick antes das mortes, e a comida antes dos golpes
   - vida 3, come peixe que cura 4, leva 5 → sobrevive com 2; os dois lados com golpe fatal no mesmo tick → os dois morrem
6. WHEN alguém causa dano THEN SHALL ganhar experiência no estilo escolhido (Ataque, Força ou Defesa) e em Vida; the page SHALL deixar trocar o estilo, que SHALL continuar ao voltar
7. WHEN alguém come THEN SHALL recuperar a vida do alimento, até o máximo, com linha `eat`; IF não for comida ou a vida estiver cheia THEN SHALL recusar com `cannot_eat` ou `not_hurt`, sem gastar
8. WHEN um monstro morre THEN cada item do loot SHALL ser gravado, com origem própria, e só então aparecer, visível só ao matador por 60 s; o monstro SHALL voltar inteiro depois do seu tempo
9. The aggressive monsters SHALL atacar quem chega perto dentro do Charco, exceto quem tem o dobro do nível deles ou já luta com outro; SHALL desistir longe de casa, voltar e recuperar a vida
10. IF alguém é golpeado enquanto produz ou coleta THEN a atividade SHALL parar; IF estiver parado THEN SHALL revidar sozinho
11. WHILE está vivo e ferido, a pessoa SHALL recuperar 1 ponto de vida por minuto
12. The page SHALL mostrar a vida de quem luta ao redor, cada golpe com o dano, e a própria vida sempre
13. The simulation SHALL levar entre 10 e 15 horas, do zero, até vestir o conjunto de aço de maré, somando minerar, forjar e lutar para chegar a Ataque e Defesa 30

### S2: OPE-12, morrer e recuperar os itens no túmulo (P1)

Da vida zero ao túmulo recolhido.

**Acceptance Criteria**

14. WHEN a vida chega a zero THEN o personagem SHALL parar de agir e de ser atacado, e qualquer ordem SHALL ser recusada com `dead`, até a morte ser gravada; se algo dele já estava em trânsito, a morte SHALL esperar isso terminar
15. The rules SHALL manter as 3 unidades de maior valor entre mochila e equipamento, contando cada unidade de uma pilha, e mandar o resto ao túmulo
    - 25 vinténs e uma faca (8) → ficam a faca e 2 vinténs; o banco nunca muda
16. WHEN a morte é gravada THEN SHALL renascer na cidade com vida cheia, e the page SHALL mostrar local, prazo e o que ficou no túmulo, com marca no mapa; IF não sobrou nada além das 3 unidades THEN não SHALL haver túmulo
17. The database SHALL gravar personagem, túmulo e livro-razão em uma transação, com linhas `death`
18. IF a gravação da morte for recusada THEN o personagem SHALL continuar morto e fora do mundo, e the server SHALL tentar de novo, sem perder nem duplicar item
19. WHEN o dono pede para abrir o túmulo THEN the server SHALL levá-lo até lá e só abrir em cima dele: SHALL levar o que couber, na mesma transação, com linhas `reclaim`; o resto SHALL continuar com o mesmo prazo; vazio, SHALL sumir
20. IF outra pessoa pede o túmulo pelo id THEN SHALL receber `not_there`
21. WHEN a conexão cai em combate THEN o personagem SHALL continuar vulnerável até 10 s sem golpe, com teto de 60 s; ao voltar nesse tempo SHALL reassumi-lo; ao parar o servidor SHALL sair na hora, com a vida que tinha
22. The database SHALL guardar a vida; quem sai ferido SHALL voltar ferido, e quem estava com vida zero SHALL morrer ao voltar
23. WHEN 15 minutos passam, com ou sem o dono, THEN o túmulo SHALL sumir com linhas `grave_expired`; WHEN o servidor volta THEN o prazo SHALL ganhar o tempo parado; WHILE mudanças de dono não podem ser gravadas, o prazo SHALL não correr; morrer de novo SHALL criar outro túmulo, com prazo próprio
24. IF o servidor cair antes, durante ou depois da gravação da morte ou da abertura THEN cada item SHALL estar em um lugar só, e the audit SHALL conferir personagens e túmulos

## Out of scope

| Excluded | Why |
| --- | --- |
| luta entre jogadores, momento do último golpe no banco | PvP (OPE-20); aqui quem sai em combate fica no mundo, então nada disso é lido |
| chefe, golpe especial | Boss (OPE-21) |
| luta à distância, magia | fora do MVP no Design Doc |
| túmulo visível a outras pessoas | só o dono precisa dele |

## Assumptions

Decididas pelo agente, sem pergunta ao dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a
mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| agressivos, estilos e regeneração | os três defaults da fatia Combat do Design Doc | aprovados com o documento | n |
| nível de combate | média de Ataque, Força, Defesa e Vida | é o que o "dobro do nível" compara | n |
| o mais fraco não ataca primeiro | sim, por dado | dá ao novato um começo sem surpresa | n |
| quem já luta com um monstro não é atacado por outro | sim | evita morte em bando antes de haver como reagir | n |
| escala da experiência | 45 em vez de 60, e 20 por ponto de dano | cabe o conjunto vestido em 10 a 15 h | n |

**Open questions:** as cinco premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-11 e OPE-12 - binding - títulos e linhas das issues
- Linear, Design Doc 18c80772 - binding - fatias Combat e Session, D1, D2, D3, D5, D6, D7 e D8
- Linear, TDD f43294c2 - binding - seções 4.3, 4.4, 4.6 e 8
