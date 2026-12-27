# Inventory

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD (seção 16, 2026-12-26) ao `plan.md`
**Settled mid-build:** none
**Review:** sent at 7e54ff4
**Fix pass:** done - linhas do livro-razão só saem da memória quando gravadas, e cada gravação leva as que faltam (1); `busy` vale também para quem já tem algo em trânsito, ao largar e ao pegar (2); saída recusada é tentada de novo e passa adiante para quem volta (3); mochila cheia recusa antes de andar e o prazo do chão é conferido no início do tick (notas); depois da revisão, para a integração contínua passar: botões mantidos entre redesenhos e resolução adaptável (AD-024, AD-025), sem nova revisão
**Break the plan:** round 1 - critical: 2 - gravação sem linha no livro-razão não tinha como ser reconhecida após resposta perdida (14, 15); espaço de quem chega ou volta não era reservado, e um item confirmado podia sumir (10); high: 3 - volta com estado antigo sem a proteção que sai junto com a fila atual (29), item alheio pego por id adivinhado (6), quem volta durante a espera era tirado do mundo (19)

## Problem

O personagem não tem nada: não carrega, não veste, não guarda nem compra. O ciclo do jogo (coletar,
produzir, lutar, negociar) é todo feito de itens mudando de lugar. E o que é caro errar no projeto é
justamente isso: um item duplicado contamina a economia, e o conserto é apagar o progresso de todos
(Design Doc, Resumo). A gravação que existe hoje só guarda posição: repete para sempre o que o banco
recusa e não sabe se valeu uma gravação cuja resposta se perdeu.

Quando isto for entregue, a pessoa larga, pega, veste, guarda, compra e vende itens de verdade, e
nenhuma queda cria ou duplica um deles.

## Must never

Lista proposta pelo agente, a partir de D2, D3 e D8; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| um item ter dois donos, nem após queda | os dois lados e o livro-razão na mesma transação; o item só aparece no destino depois de confirmada | 8, 9, 12, 13 |
| uma gravação valer duas vezes, ou ser dada por perdida tendo valido | toda gravação leva a versão de cada personagem de n a n+1: ao voltar de uma resposta perdida, versão n+1 quer dizer que valeu; mudança de dono confere também o seu identificador no livro-razão (door 2) | 14 |
| um estado velho desfazer um novo | a versão esperada no `UPDATE`; a fila é uma só e em ordem (door 2) | 15 |
| um processo que perdeu o lugar gravar | a fila usa a própria conexão que segura a trava, e confere a época ao voltar (door 2) | 16 |
| valor surgir ou sumir sem registro | toda criação, transferência e destruição gera linha no livro-razão, na mesma transação do saldo; conferência por comando | 17, 28 |
| cliente modificado usar o que não tem | o cliente envia só o espaço e a quantidade; posse, espaço, ouro e distância são conferidos no tick | 4, 6, 22, 24 |
| um item confirmado não ter onde ficar | o espaço de quem sai e o de quem chega ficam travados até a resposta, para todas as ações | 10 |
| alguém pegar o que só o dono pode ver | o tick trata item não visível como inexistente, com a mesma resposta | 6 |
| pegar duas vezes o mesmo item do chão | o item sai do chão no tick, e a origem é única entre as entradas (door 1) | 11 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| no PostgreSQL, a conexão que cai antes de `COMMIT` não grava nada, e a que cai depois gravou tudo | test | `apps/server/test/writer.test.ts`, com PostgreSQL 16 real |
| a trava de sessão só passa a outra conexão quando a anterior terminou, então quem a obtém já vê o resultado final dela | test | `apps/server/test/writer.test.ts` |

## Shape

Reusa o mundo, a visão por diferença, o login e a sessão de jogo. As regras que mudam resultado
(espaço, posse, preço, prazo no chão, quem pega) ficam em `packages/rules`, sem rede nem banco,
cobertas por unidade e por propriedade; a gravação fica em módulos do servidor testados com PostgreSQL real.

1. a pessoa usa um espaço, um item do chão ou um balcão -> `apps/client` (exists) - envia `intent` com espaço, item ou alvo
2. `apps/server` (exists) - valida com `packages/protocol` (exists) e guarda a intenção até o tick
3. `packages/rules` (exists) - confere e aplica; o que troca de dono fica em trânsito e sai como mudança pedida
4. `writer` (door 2) - em uma transação, grava os personagens inteiros e as linhas de `value_ledger` (door 1)
5. `packages/rules` (exists) - no tick seguinte à confirmação, conclui: o item aparece no chão ou na mochila; na recusa, volta a quem o tinha
6. out: `tick` com o que mudou ao redor e, só para o dono, mochila, equipamento e janela aberta

```mermaid
sequenceDiagram
    participant C as apps/client
    participant S as apps/server
    participant P as packages/protocol
    participant R as packages/rules
    participant W as writer
    C->>S: 1. largar o espaco 3
    S->>P: 2. valida
    S->>R: 3. tick
    R-->>S: 3. mudanca, item em transito
    S->>W: 4. personagem sem o item e livro-razao
    W-->>S: 4. gravado
    S->>R: 5. confirma no tick seguinte
    S-->>C: 6. item no chao
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | personagem gravado passa a ser posição, mochila, equipamento e banco juntos; entidades visíveis deixam de ser só jogadores (`kind` ganha `item`); os balcões vêm do mapa, que os dois lados já têm |
| stored data | `002-inventory.sql` cria `item_stack`, `value_ledger` e `server_epoch`; personagens anteriores ficam sem itens, e não há nenhum em produção |
| shared code | `createSaveQueue` e `Database.write` saem; entram `Writer`, `Keeper` e as gravações de personagem em `apps/server/src/db` - callers (`grep -rn "createSaveQueue\|\.write(\|recorder"`): `apps/server/src/server.ts`, `apps/server/src/game.ts`, `apps/server/src/store.ts`, `apps/server/test/game.test.ts` |
| shared code | `runTick` ganha ações, relógio em ticks e sorteio - callers (`grep -rn "runTick\|createWorld"`): `apps/server/src/game.ts`, `packages/rules/test/world.test.ts` |
| readers | minimapa e nomes passam a ignorar o que não é pessoa |

```mermaid
erDiagram
    character ||--o{ item_stack : "possui"
    character ||--o{ value_ledger : "origem ou destino"
    value_ledger ||--o| value_ledger : "largado vira pego"
```

New: `item_stack`, `value_ledger`, `server_epoch`. One-way constraints: dono + lugar + posição únicos, quantidade
maior que zero, origem única entre as entradas vindas do chão (door 1).

```mermaid
stateDiagram-v2
    [*] --> Mochila : comprado ou inicial
    Mochila --> Equipamento : vestir
    Equipamento --> Mochila : tirar
    Mochila --> Banco : depositar
    Banco --> Mochila : sacar
    Mochila --> EmTransito : largar
    EmTransito --> ChaoSoDono : gravado
    EmTransito --> Mochila : recusado
    ChaoSoDono --> ChaoDeTodos : 60 s
    ChaoSoDono --> EmTransito : o dono pega
    ChaoDeTodos --> EmTransito : alguem pega
    EmTransito --> ChaoDeTodos : recusado ao pegar
    ChaoDeTodos --> [*] : 3 min
    Mochila --> [*] : vendido
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `WS /ws` | `hello`, `intent` com as ações `walk`, `move`, `equip`, `unequip`, `drop`, `pick_up`, `use`, `close`, `deposit`, `withdraw`, `buy`, `sell` | `welcome` e `tick` com `you`; `rejected` com o motivo | `101`, `401`, `403`, `429` | dono da sessão; sem sessão `401`, de outra origem `403` |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| estrutura do banco | `item_stack(character_id, place, position, item, quantity)`, chave em personagem + lugar + posição, `place` em `inventory`, `equipment`, `bank`, `quantity > 0`; `value_ledger(id, change_id uuid, at, reason, from_kind, from_id, to_kind, to_id, item, quantity > 0, origin uuid)`, índice único em `origin` onde `reason = 'pick_up'`; donos em `character`, `ground`, `shop`, `game` | saldo como soma do livro-razão, sem `item_stack` - ler um personagem exigiria somar todo o histórico |
| caminho de gravação | uma fila, uma conexão com a trava, `BEGIN … COMMIT` por trabalho, `character.version` esperada na hora de executar; só é definitiva a recusa por versão ou por erro das classes SQLSTATE 21, 22, 23 e 42, e todo o resto, como disco cheio ou banco só de leitura, é repetido; `server_epoch` cresce a cada subida e é conferida ao reconectar | a fila atual - repete para sempre o que o banco recusa e não distingue gravação perdida de gravação feita |
| itens como dado | `packages/content/data/items.json`: `id` estável em inglês, `value`, `stackable`, `slot`, `icon`; textos em `item.<id>` | número sequencial como id - um item renumerado viraria outro no banco |
| intenções de item | `{"action":"drop","slot":3}`, `{"action":"pick_up","target":"g12"}`, `{"action":"deposit","slot":3,"quantity":5}`, `{"action":"buy","item":"bread","quantity":1}` | enviar o item em vez do espaço - deixaria ambíguo qual pilha |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-7, largar, pegar e vestir itens (P1)

Um item passa de uma pessoa a outra pelo chão sem duplicar, nem com o servidor caindo no meio.

**Acceptance Criteria**

1. WHEN alguém cria o personagem THEN the server SHALL dar a ele, na mesma transação e com linhas de motivo `starter`, uma faca de convés, 3 pães e 25 vinténs
2. The page SHALL mostrar a mochila de 28 espaços e o equipamento, com ícone, quantidade e nome ao passar o mouse, e SHALL trocar dois espaços de lugar ao arrastar um sobre o outro
3. WHEN a pessoa usa um item vestível THEN the server SHALL trocá-lo com o que estiver naquele lugar do corpo, sem precisar de espaço livre; os demais SHALL ver arma e escudo na mão do personagem
4. IF o espaço estiver vazio, o item não for vestível, ou faltar espaço para tirar THEN the server SHALL recusar com o motivo e nada SHALL mudar
5. WHEN a pessoa larga um espaço THEN the server SHALL gravar a saída e só depois mostrar o item no chão, no quadrado em que ela estava; até lá o item aparece apagado na mochila e não pode ser usado
6. WHEN a pessoa clica em um item do chão que pode ver THEN the server SHALL levá-la até ele e pegá-lo ao chegar; IF ele não existir ou só outra pessoa puder vê-lo THEN SHALL recusar com `not_there`, igual nos dois casos; IF não houver espaço THEN SHALL recusar com `inventory_full` e deixar o item; uma nova ordem no caminho desiste
7. WHILE um item largado tem menos de 60 s no chão the server SHALL mostrá-lo só a quem largou; depois, a todos ao alcance de visão; aos 3 min, SHALL fazê-lo sumir
   - 99 ticks → só o dono; 100 → todos; 299 → ainda está; 300 → some
8. WHEN dois jogadores tentam pegar o mesmo item no mesmo tick THEN the server SHALL dá-lo a um deles, por ordem sorteada a cada tick, e o outro SHALL vê-lo sumir
9. IF a gravação de quem larga for recusada em definitivo THEN the server SHALL devolver o item ao mesmo espaço e avisar para tentar de novo; IF for a de quem pega, SHALL devolvê-lo ao chão com o prazo que tinha
10. WHILE uma mudança de dono de alguém não foi confirmada the server SHALL adiar outra mudança de dono e a gravação periódica dele, sem parar o tick nem as demais ações
    - o espaço do item que sai e o do que chega ficam travados até a resposta: não dá para usar, mover, depositar nem ocupar; pegar com um só espaço livre e sacar antes da confirmação → o saque recebe `inventory_full`
    - compra, venda, depósito, saque e vestir envolvem uma pessoa só: valem na hora, sem trânsito, e vão inteiros na próxima gravação com suas linhas do livro-razão
11. The database SHALL recusar uma segunda entrada vinda do mesmo item do chão
12. IF o servidor cair depois de gravar a saída e antes de alguém pegar THEN o item SHALL ter deixado de existir, com a saída registrada
13. IF o servidor cair em qualquer instante de largar e pegar THEN, ao subir, a soma de cada item entre os personagens SHALL ser no máximo a de antes, nunca maior, e the audit SHALL conferir
14. IF a resposta de uma gravação se perder THEN the server SHALL conferir se a versão já avançou antes de repetir, e a gravação SHALL valer uma vez só, seja mudança de dono, periódica ou de saída; as gravações seguintes SHALL continuar funcionando
15. IF uma gravação trouxer versão diferente da esperada THEN the database SHALL recusá-la por inteiro, e the server SHALL tirar o personagem do mundo sem gravar, porque outra coisa o escreveu; IF for recusada por outro erro definitivo THEN SHALL manter o personagem e as linhas pendentes e tentar de novo na próxima gravação
16. IF a trava passar por outro processo THEN the server SHALL parar com código 1 sem gravar mais nada
17. The server SHALL gravar no livro-razão uma linha para cada criação, saída e entrada, com motivo, origem, destino, item e quantidade, na mesma transação do saldo
18. IF a fila de gravação estiver atrasada em mais de 60 s THEN the server SHALL recusar novas mudanças de dono com `busy`, e o resto do jogo SHALL seguir
19. WHEN alguém cai ou sai com algo em trânsito THEN the server SHALL manter o personagem no mundo até a confirmação e só então gravar a saída; IF a pessoa voltar antes disso THEN SHALL reassumir o personagem e a saída SHALL ser esquecida

### S2: OPE-8, guardar no banco e negociar na loja (P1)

A pessoa deposita, saca, compra e vende em Porto Candeia, e o livro-razão confere.

**Acceptance Criteria**

20. WHEN a pessoa clica no balcão do banco ou da loja THEN the server SHALL levá-la até ele e abrir a janela ao chegar a 1 quadrado; andar, sair ou usar o X fecha
21. WHEN a pessoa deposita uma quantidade THEN the server SHALL somar ao item no banco, em qualquer posição que ele já ocupe, tirando de todas as pilhas do mesmo item se a quantidade pedir; WHEN saca, SHALL pôr na mochila o que couber
    - 5 pães em 5 espaços, depositar 3 → 2 na mochila, 3 em um espaço do banco; sacar 10 pães com 4 espaços livres → 4 na mochila
22. IF o banco tiver 200 espaços ocupados e o item for novo THEN the server SHALL recusar com `bank_full`
23. WHEN a pessoa compra THEN the server SHALL cobrar o valor de referência por unidade e entregar tudo; WHEN vende, SHALL pagar 40% do valor de referência por unidade, arredondado para baixo
    - faca de valor 8 → vende por 3; 3 facas → 9, não 9,6; item de valor 2 → recusa com `worthless`
24. IF faltar ouro ou espaço para a compra inteira THEN the server SHALL recusar com `not_enough_coins` ou `inventory_full`, e nada SHALL mudar
    - mochila cheia, compra que gasta exatamente todo o ouro → o espaço das moedas serve para o item
25. IF a pessoa pedir algo de uma janela que não está aberta para ela THEN the server SHALL recusar com `not_there`
26. The server SHALL não vender nem comprar `coin`, e SHALL vender só o que a loja lista
27. The page SHALL permitir depositar, sacar, comprar e vender 1, 5, 10 ou tudo, e SHALL mostrar o motivo de cada recusa em português ou inglês
28. WHEN o operador roda `npm run operator -- audit` THEN the system SHALL comparar, por personagem e item, o saldo com entradas menos saídas, imprimir cada diferença e sair com 1 se houver alguma, sem interferir no servidor
29. WHEN um personagem é carregado THEN the server SHALL restaurar mochila, equipamento e banco como estavam, lidos pela mesma fila que grava, depois da gravação de saída anterior; IF um item gravado não existir mais no catálogo THEN SHALL recusar a entrada com erro no registro, sem apagar nada

## Out of scope

| Excluded | Why |
| --- | --- |
| exigência de nível para vestir | Skills (OPE-9) |
| comer | Combat (OPE-11); aqui o pão é só um item |
| conferência diária automática | Operation (OPE-17); o comando já existe |
| largar parte de uma pilha | não está na fatia; larga-se a pilha |
| mostrar capacete e armadura no modelo | os pacotes CC0 em uso não têm peças avulsas |

## Assumptions

Decididas pelo agente, sem pergunta ao dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a
mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| capacidade, moeda e loja | 28 e 200 espaços; ouro é item empilhável; loja sem limite de estoque, compra por 40% | defaults aprovados na fatia Inventory do Design Doc | n |
| nome da moeda | vintém, a moeda miúda portuguesa | nome próprio e coerente com o porto | n |
| itens iniciais | faca de convés, 3 pães e 25 vinténs | sem eles não há o que largar nem com que comprar | n |
| lugares do corpo | arma, escudo, cabeça e corpo | bastam para 3 níveis de equipamento | n |
| loja aceita qualquer item vendável | sim | uma loja só no alfa | n |

**Open questions:** as cinco premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-7 e OPE-8 - binding - títulos e linhas das issues
- Linear, Design Doc 18c80772 - binding - fatia Inventory, D2, D3, D5, D6 e D8
- Linear, TDD f43294c2 - binding - seções 4.3, 4.4, 4.6, 7 e 8
