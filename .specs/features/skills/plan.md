# Skills

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD (seção 16, 2026-12-26) ao `plan.md`
**Settled mid-build:** none
**Review:** sent at 7f02b91
**Fix pass:** done - a página oferece vender também o que não vale nada, e mostra a resposta da loja (1)
**Break the plan:** round 1 - critical: 0 - high: 6 - ritmo furado por ordens repetidas (3); novato sem dinheiro para as ferramentas e beco sem saída (20, 21); ritmo medido sem vestir (14 e Differences); veio vazio invisível para quem chega depois (4); volta de versão barrava quem tivesse item novo (22, door 4); experiência fora do caminho de quem volta antes da gravação (12)

## Problem

Tudo que existe no jogo vem da loja ou do kit inicial, e ninguém melhora em nada. Sem coletar e produzir
não há ciclo, e sem níveis não há motivo para voltar amanhã. A mina e o cais são só cenário.
Evidência: Design Doc, "Um ciclo fechado" e fatia Skills.

Quando isto for entregue, a pessoa tira minério do veio, forja a própria arma e a veste; pesca, cozinha e
às vezes queima a comida; e vê os níveis subirem.

## Must never

Lista proposta pelo agente, a partir de D1 e D8; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| cliente modificado coletar mais rápido, sem nível ou sem ferramenta | o cliente só diz o alvo; o tick da próxima tentativa é do personagem, não da ordem; sorteio, nível, ferramenta e distância são conferidos a cada tentativa | 3, 5, 6 |
| experiência andar para trás ou sumir | é gravada na mesma transação do personagem inteiro, com a mesma versão, e é campo obrigatório também na memória de quem está saindo | 12, 13 |
| material sumir sem produto, ou produto sair sem material | cada unidade troca tudo de uma vez, ou nada; as linhas do livro-razão vão juntas | 9, 10 |
| alguém ficar sem dinheiro, sem ferramenta e sem como recomeçar | algas na praia, que não pedem ferramenta e a loja compra | 21 |
| um veio render duas vezes para o mesmo acerto | o acerto esgota o veio no mesmo tick, e a ordem é a sorteada | 4 |

## External behavior

None - nenhum terceiro novo é tocado; o PostgreSQL é usado como em Inventory.

## Shape

Reusa o tick, `Container`, o livro-razão do personagem, a gravação inteira e a janela de balcão. As regras
(chance, ritmo, nível, custo) ficam em `packages/rules`, com sorteio entregue de fora, cobertas por unidade
e pelo sorteio de `conservation.test.ts`; o ritmo de progresso é medido por simulação das próprias regras.

1. a pessoa clica em um veio, no mar piscoso, na forja ou no forno -> `apps/client` (exists) - envia `gather`, `use` ou `produce`
2. `apps/server` (exists) - valida com `packages/protocol` (exists) e entrega ao tick
3. `packages/rules` (exists) - leva até lá, confere e mantém uma atividade que tenta de novo a cada poucos ticks
4. `packages/rules` (exists) - no acerto, muda mochila e experiência, anota no livro-razão e esgota o veio
5. `apps/server` (exists) - grava experiência em `character_skill` (door 1) junto do personagem inteiro
6. out: `tick` com veios esgotados e quem está trabalhando ao redor e, só para o dono, experiência e progresso

```mermaid
sequenceDiagram
    participant C as apps/client
    participant S as apps/server
    participant P as packages/protocol
    participant R as packages/rules
    C->>S: 1. minerar o veio
    S->>P: 2. valida
    S->>R: 3. tick, atividade
    R->>R: 4. sorteio, item, experiencia
    S->>S: 5. grava na proxima gravacao
    S-->>C: 6. veio esgotado, +xp
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `Snapshot` do personagem ganha `skills`; vestir passa a exigir nível, então `equip` pode recusar o que antes aceitava |
| stored data | `003-skills.sql` cria `character_skill`; skill sem linha é experiência zero, então nada a preencher |
| shared code | `writeCharacters`, `loadCharacter` e `createPlayer` levam as skills - callers (`grep -rn "Snapshot\|createPlayer\|stacks"`): `packages/rules/src/player.ts`, `packages/rules/src/world.ts`, `apps/server/src/db/characters.ts`, `apps/server/src/game.ts`, testes |
| shared code | `stations` do mapa ganha os tipos `forge` e `stove` - callers (`grep -rn "stations"`): `packages/content/src/map.ts`, `packages/rules/src/world.ts`, `apps/server/src/game.ts`, `apps/client/src/panels.ts`, `apps/client/src/render/stage.ts` |
| readers | `gear` do protocolo vira `look`, com o que a pessoa está fazendo |

```mermaid
erDiagram
    character ||--o{ character_skill : "evolui"
    character ||--o{ value_ledger : "coleta e produz"
```

New: `character_skill` e sua relação. One-way constraints: personagem + skill únicos, experiência não negativa (door 1).

```mermaid
stateDiagram-v2
    [*] --> Parado
    Parado --> Tentando : chegou ao veio com ferramenta, nivel e espaco
    Tentando --> Tentando : errou
    Tentando --> Esperando : veio esgotado por qualquer um
    Esperando --> Tentando : veio voltou
    Tentando --> Parado : andou, mochila cheia ou perdeu a ferramenta
    Esperando --> Parado : andou
    Parado --> Produzindo : receita com material
    Produzindo --> Produzindo : mais uma unidade
    Produzindo --> Parado : acabou, andou ou faltou material
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `WS /ws` | `intent` ganha `gather` e `produce` | `welcome` e `tick` ganham `look`, `you.skills` e `you.activity`; `rejected` ganha `level_too_low`, `no_tool`, `no_materials` | `101`, `401`, `403`, `429` | dono da sessão; sem sessão `401`, de outra origem `403` |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| estrutura do banco | `character_skill(character_id, skill, xp bigint >= 0)`, chave em personagem + skill | guardar o nível - mudar a curva exigiria reescrever todos |
| skills | `mining`, `smithing`, `fishing`, `cooking`, `attack`, `strength`, `defence`, `vitality`, nesta grafia no banco | nomes traduzidos - o banco depende do texto |
| conteúdo | `resources.json` (o que cada veio dá), `recipes.json` (material, produto, experiência, onde) e `nodes` no mapa, cada um com `id` estável | regra no código para cada recurso - contraria D5 |
| itens novos | uma versão que não os conhece os guarda em `place = 'shelved'`, em vez de recusar quem os tem; minério, barra e quatro peças em cobre, ferro e aço de maré; três peixes crus e prontos; `burnt_fish`, `seaweed` | recusar a entrada, como em Inventory - voltar de versão trancaria quem coletou algo |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-9, minerar e forjar o próprio equipamento (P1)

Do veio de minério à arma vestida, ganhando níveis.

**Acceptance Criteria**

1. The page SHALL mostrar as 8 skills com nível, de 1 a 50, e quanto falta para o próximo; WHEN alguém ganha experiência THEN SHALL avisar quanto, e SHALL destacar a subida de nível
2. The rules SHALL calcular o nível só pela experiência, sem nunca passar de 50
   - 0 → nível 1; um ponto antes do limite → nível anterior; o limite exato → o novo nível
3. WHEN alguém com picareta clica em um veio THEN the server SHALL levá-lo ao lado, e tentar a cada 4 ticks, com chance que cresce com o nível; no acerto, SHALL dar um minério, experiência e uma linha `gather` no livro-razão
    - repetir a ordem no mesmo veio não reinicia a espera; trocar de veio, de receita ou de ordem não a encurta: 20 ordens em 20 ticks → no máximo 5 tentativas
4. WHEN dois mineram o mesmo veio THEN o primeiro acerto SHALL esgotá-lo para os dois, sem segundo minério no mesmo tick, e the page SHALL mostrar o veio vazio, também a quem chega ou reconecta depois; quando voltar, quem ficou ao lado SHALL continuar sozinho
5. IF faltar nível, ferramenta ou espaço THEN a ação SHALL não começar, com `level_too_low`, `no_tool` ou `inventory_full`, e the page SHALL dizer o nível exigido
6. IF, durante a coleta, a mochila encher, a ferramenta sair da mochila ou a pessoa andar THEN the server SHALL parar a atividade
7. WHEN alguém usa a forja THEN the page SHALL listar as receitas com nível, material e o que falta
8. WHEN alguém manda produzir uma quantidade THEN the server SHALL fazer uma unidade a cada 4 ticks, até a quantidade, até acabar o material ou até a pessoa andar, e the page SHALL mostrar o progresso por unidade
   - material para 3, pedido de 10 → faz 3 e para; andar no meio da 2ª → 1 feita, material da 2ª intacto
9. The server SHALL gastar o material e entregar o produto no mesmo tick, com uma linha `produce` para cada item gasto e cada item feito
   - mochila cheia, receita que gasta 2 espaços e devolve 1 → funciona
10. IF faltar nível, material ou martelo para começar THEN the server SHALL recusar com `level_too_low`, `no_materials` ou `no_tool`, e nada SHALL mudar
11. IF a pessoa tentar vestir algo acima do seu nível THEN the server SHALL recusar com `level_too_low`: arma pede Ataque; escudo, elmo e couraça pedem Defesa; cobre nível 1, ferro 15, aço de maré 30
12. The database SHALL guardar a experiência por skill na mesma transação do personagem inteiro, e ao voltar the page SHALL mostrar os mesmos níveis, inclusive quando a pessoa volta antes de a gravação de saída terminar ou depois de ela ser recusada
13. IF o servidor cair THEN minério, material e experiência SHALL voltar juntos à última gravação, e the audit SHALL conferir
14. The simulation SHALL levar entre 10 e 15 horas de jogo para alguém que minera e forja sem parar, do zero, forjar as quatro peças de aço de maré, medida pelas regras reais no teste automático

### S2: OPE-10, pescar e cozinhar comida (P1)

Do cais ao prato pronto, com chance de queimar.

**Acceptance Criteria**

15. WHEN alguém com linha de pesca clica em um ponto de pesca THEN the server SHALL proceder como na mineração, com o peixe do ponto, sem esgotá-lo, para quantos estiverem ali
16. WHEN alguém cozinha no forno THEN the server SHALL produzir como na forja, sem martelo; IF queimar THEN o peixe cru SHALL virar `burnt_fish`, sem experiência, com aviso
17. The rules SHALL reduzir a chance de queimar de 50% no nível mínimo do peixe a zero 20 níveis acima
18. The shop SHALL não pagar nada por comida queimada, e the page SHALL dizer isso
19. The world SHALL ter veios de cobre e de ferro na Mina da Encosta, de aço de maré no fundo da mina, e os três pontos de pesca no Cais Velho, todos alcançáveis a pé da praça
20. The starter kit SHALL bastar para comprar picareta e martelo e forjar e vestir uma espada de cobre, sem vender nada
21. The world SHALL ter algas na praia, que qualquer um colhe sem ferramenta, e the shop SHALL comprá-las: quem não tem nada SHALL conseguir juntar o preço de uma picareta
22. IF um personagem tiver um item que esta versão não conhece THEN the server SHALL deixá-lo entrar, guardando esse item à parte, intacto e gravado de novo a cada vez; quando a versão voltar a conhecê-lo, SHALL devolvê-lo ao banco

## Out of scope

| Excluded | Why |
| --- | --- |
| comer, e parar de produzir ao ser atacado | Combat (OPE-11); o ponto de parada já existe para ele usar |
| treinar Ataque, Força, Defesa e Vida | Combat; aqui só aparecem no nível 1 |
| veio com o dobro do rendimento na Vazante | PvP (OPE-20) |
| preços finais | a simulação econômica roda antes do alfa, na validação da release |

## Assumptions

Decididas pelo agente, sem pergunta ao dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a
mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| nível máximo, faixas e ritmo | 50; equipamento nos níveis 1, 15 e 30; terceira faixa em 10 a 15 h | defaults aprovados na fatia Skills do Design Doc | n |
| terceiro metal | aço de maré, forjado de minério que só o mar trabalha | nome próprio, ligado ao tema do porto | n |
| martelo na forja, nada no forno | sim | dá uso ao martelo da loja sem criar outra ferramenta | n |
| nível de Ataque e Defesa trava o equipamento antes de Combat existir | sim; por ora só se veste o cobre | a regra é da fatia Skills; o treino chega em OPE-11 | n |

**Open questions:** as quatro premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

| Source shows | Product shows | Confirmed |
| --- | --- | --- |
| Design Doc, Skills: chegar ao terceiro nível de equipamento em 10 a 15 horas | mede-se forjar o conjunto; vestir pede Ataque e Defesa 30, que só se treinam em Combat (OPE-11), onde o tempo total será medido de novo | n - decidido pelo agente |

## Sources

- Linear OPE-9 e OPE-10 - binding - títulos e linhas das issues
- Linear, Design Doc 18c80772 - binding - fatia Skills, D1, D5, D6 e D8, e as áreas propostas em Quest
- Linear, TDD f43294c2 - binding - seções 4.3, 4.4, 4.6 e 8
