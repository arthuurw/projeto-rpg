# World

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD (seção 16, 2026-12-26) ao `plan.md`
**Settled mid-build:** none
**Review:** sent at 5fbf29a
**Fix pass:** done - `ping` e `pong` contam no limite e há teto de bytes por conexão; a página abre por endereço de rede em HTTP; o resumo do conteúdo cobre textos e terrenos; `npm run load` gera a página antes
**Break the plan:** round 1 - critical: 1 - quadros por segundo sem medição nem registro: virou orçamento de cena medido com 100 personagens (22), endereço aberto durante a carga (17) e pendência que bloqueia arte nova (Differences); high: 4 - alvo de 50 jogadores e peso da primeira carga (18, 23), fantasma de si mesmo após queda silenciosa (15), expulsão que demorava 30 s (24), página com mapa antigo (25)

## Problem

Quem abre o jogo hoje vê um número subindo. Não há mundo, personagem nem outra pessoa, então nada do
que o Design Doc promete pode ser jogado ou medido. Também não se sabe se um processo aguenta 100
pessoas dentro do tick, e o TDD (seção 15) condiciona o início de Combat a essa medição.
Evidência: Design Doc, fatia World; TDD, seções 11 e 15.

Quando isto for entregue, várias pessoas andam pelo mesmo mapa 3D e se veem, e há um número medido
para 100 delas ao mesmo tempo.

## Must never

Lista proposta pelo agente; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| cliente modificado atravessar parede ou se teletransportar | o cliente só envia o destino; `packages/rules` calcula caminho e posição | 3, 6 |
| cliente modificado descobrir quem está longe | o servidor só envia quem está a até 16 quadrados | 9 |
| uma conexão que envia sem parar atrasar o mundo | uma intenção por tick; acima de 60 mensagens em 3 s a conexão deixa de ser ouvida na hora e é derrubada em até 2 s | 7, 11, 24 |
| alguém jogar vendo um mapa diferente do que o servidor usa | `hello` leva o resumo do conteúdo, e diferença é recusada | 25 |
| conteúdo copiado do RuneScape, ou arte sem licença | mapa próprio; `CREDITS.md` com fonte e licença de cada arquivo, conferido por teste | 16 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| os pacotes KayKit usados são CC0 | doc | `LICENSE.txt` nos repositórios KayKit-Game-Assets do GitHub, lidos em 2026-12-27 |
| `ws` continua entregando mensagens depois de `close()` até 30 s, se o outro lado ignorar o encerramento | sandbox | 2026-12-27: 119.739 mensagens entregues após `close(1008)`, evento `close` aos 30.003 ms |
| o carregador glTF do Three.js cria URLs `blob:` para texturas embutidas, que a CSP precisa aceitar | test | `e2e/world.spec.ts` falha com qualquer erro no console |

## Shape

Reusa a conexão, o protocolo e o laço do tick de Base. As regras que mudam resultado (caminho, passo,
visão, ordem) ficam em `packages/rules`, sem rede, relógio nem sorteio próprios, cobertas por testes
de unidade.

1. a pessoa clica no chão -> `apps/client` (exists) - converte o ponto em quadrado e envia `intent` `walk`
2. `apps/server` (exists) - valida com `packages/protocol` (exists) e guarda só a última intenção da conexão
3. `packages/rules` (door 2) - no tick, calcula o caminho sobre o mapa de `packages/content` (door 2) e anda até 2 quadrados
4. `apps/server` (exists) - compara o que cada jogador via com o que vê e envia `tick` só com a diferença
5. out: `apps/client` (exists) anima os personagens até a posição confirmada

```mermaid
sequenceDiagram
    participant C as apps/client
    participant S as apps/server
    participant P as packages/protocol
    participant R as packages/rules
    participant M as packages/content
    C->>S: 1. intent walk
    S->>P: 2. valida
    S->>R: 3. tick com as intencoes
    R->>M: 3. mapa
    R-->>S: 4. posicoes novas
    S-->>C: 4. tick com a diferenca
    Note over C: 5. anima
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `hello` leva o resumo do conteúdo e a aba; `welcome` e `tick` levam o mundo ao redor; `PROTOCOL_VERSION` passa a 2 |
| shared code | `serverMessageSchema` e `clientMessageSchema` mudam - callers (`grep -rn "MessageSchema\|parseServerMessage\|parseClientMessage"`): `apps/server/src/server.ts`, `apps/client/src/connection.ts` |

Data: none - personagens anônimos vivem só na memória até Session.

```mermaid
stateDiagram-v2
    [*] --> Parado : entra no mundo
    Parado --> Andando : intencao com caminho
    Andando --> Andando : nova intencao
    Andando --> Parado : chegou
    Parado --> [*] : desconecta
    Andando --> [*] : desconecta
    Parado --> Parado : a mesma aba volta e reassume
    Andando --> Andando : a mesma aba volta e reassume
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `WS /ws` | `hello`, `intent` | `welcome`, `tick`, `rejected`, `closing` | `101`, `403` | páginas da mesma origem ou listadas em `ALLOWED_ORIGINS`; as demais recebem `403` |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| mensagens do mundo | `{"type":"hello","protocol":2,"content":"1f3a…","tab":"<uuid>"}`; `{"type":"intent","seq":1,"action":"walk","target":{"x":40,"y":44}}`; `{"type":"welcome","tick":9,"tickMs":600,"self":"p1","entities":[{"id":"p1","kind":"player","x":40,"y":44}]}`; `{"type":"tick","tick":10,"ack":1,"enter":[],"move":[{"id":"p1","steps":[[41,44],[42,44]]}],"leave":[]}`; `{"type":"rejected","seq":1,"reason":"out_of_map"}`; `closing` ganha `session_taken` | enviar o mundo inteiro a cada tick - revela quem está longe e multiplica o tráfego por jogador |
| organização | `packages/content` (`data/*.json` e o leitor que os valida) e `packages/rules` | regras dentro do servidor - testes precisariam de rede |
| formato do mapa | JSON com `size`, `fill`, `shapes` (terreno por polígono), `objects` (modelo, posição, área ocupada) e `regions`; vira grade de quadrados ao carregar | matriz de quadrados escrita à mão - ilegível em revisão e fácil de errar |
| dependência | `three` no cliente | motor de jogo exportado - rejeitado no TDD, seção 13 |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-3, andar pelo mapa 3D e ver outro jogador (P1)

Duas pessoas em navegadores diferentes andam por Porto Candeia e veem uma à outra se mexer.

**Acceptance Criteria**

1. WHEN alguém abre o jogo THEN the system SHALL mostrar o mundo em 3D com o próprio personagem na praça da cidade, o minimapa e o nome da região
2. WHEN a pessoa clica em um ponto alcançável THEN the server SHALL levar o personagem pelo menor caminho em quadrados, até 2 por tick, e the page SHALL marcar o destino e animar o trajeto
3. The rules SHALL andar nas 8 direções sem entrar em quadrado bloqueado nem cortar a quina de um
   - diagonal com um dos dois vizinhos bloqueado → contorna; os dois livres → passa
4. IF o ponto não tiver caminho THEN the server SHALL levar o personagem ao quadrado alcançável mais próximo dele; empate, o de menor caminho
   - clique no mar → margem mais próxima; clique em prédio → ao lado do prédio
5. WHEN chega nova ordem durante o trajeto THEN the server SHALL trocar de destino no tick seguinte
6. IF o destino estiver fora do mapa THEN the server SHALL responder `rejected` com `out_of_map` e o número da intenção, sem mudar o trajeto
7. WHEN chegam várias intenções entre dois ticks THEN the server SHALL aplicar só a última
8. WHEN dois personagens passam pelo mesmo quadrado THEN the rules SHALL deixar os dois passarem
9. WHILE outro personagem estiver a mais de 16 quadrados em qualquer eixo the server SHALL não enviar nada sobre ele; ao cruzar esse limite, envia `enter` ou `leave`
   - distância 16 → vê; 17 → não vê
10. WHEN alguém se desconecta THEN the server SHALL tirar o personagem do mundo e avisar em `leave` quem o via, no tick seguinte
11. IF uma conexão enviar mais de 60 mensagens em 3 s THEN the server SHALL encerrá-la com 1008
12. IF uma mensagem depois do `hello` não seguir o protocolo THEN the server SHALL encerrar a conexão com 1008
13. WHEN a pessoa arrasta com o botão do meio, ou usa as setas, THEN the page SHALL girar a câmera em volta do personagem; WHEN usa a roda, SHALL aproximar ou afastar dentro de um limite
14. The page SHALL mostrar no minimapa o terreno, o próprio personagem e os outros visíveis, com o norte fixo
15. IF a conexão cair THEN the page SHALL manter a cena com o aviso de Base por cima e, ao voltar, trocar o mundo pelo de `welcome`; IF o servidor ainda não notou a queda THEN the server SHALL devolver à mesma aba o personagem que ela já tinha e encerrar a conexão antiga, sem criar outro
16. The repository SHALL listar em `CREDITS.md` a fonte, o autor e a licença CC0 de todo arquivo de arte, e um teste SHALL falhar se algum arquivo não estiver listado

### S2: OPE-4, 100 bots dentro dos alvos (P1)

Um comando põe 100 bots andando pelo canal comum e diz se o servidor ficou dentro dos alvos.

**Acceptance Criteria**

17. WHEN alguém roda `npm run load -- --bots 100 --seconds 60` THEN the system SHALL subir o servidor, conectar 100 bots pelo `/ws` e imprimir um endereço que qualquer navegador pode abrir enquanto dura, e no fim p50, p95 e máximo do cálculo do tick, atraso entre intenção e confirmação, ticks perdidos e tráfego por jogador
18. IF o p95 do cálculo do tick passar de 100 ms com até 50 bots, ou de 200 ms com mais, o p95 do atraso passar de 1 s, algum tick se perder ou um bot cair THEN the command SHALL sair com código 1; caso contrário, 0
19. WHILE o servidor roda, the server SHALL registrar a cada 60 s quantos jogadores há, ticks perdidos e p50, p95 e máximo do cálculo do tick
20. WHEN a página abre com `?debug` THEN the page SHALL mostrar quadros por segundo, chamadas de desenho e triângulos
21. The integration SHALL rodar o teste de carga com 100 bots por 20 s em todo pull request
22. WHILE 100 personagens estão à vista the page SHALL desenhar a cena com até 400 chamadas e 1 milhão de triângulos, conferidos por um teste no navegador
23. The page SHALL baixar até 30 MB na primeira carga, e SHALL reaproveitar os modelos na segunda sem baixá-los de novo
24. WHEN o servidor encerra uma conexão por 11 ou 12 THEN the server SHALL tirar o personagem do mundo e deixar de ler mensagens dela no mesmo instante, e derrubá-la em até 2 s mesmo que o outro lado ignore o encerramento
25. IF o conteúdo da página for diferente do conteúdo do servidor THEN the server SHALL recusar com `closing` `version_mismatch` antes de entrar, e the page SHALL pedir para recarregar

## Out of scope

| Excluded | Why |
| --- | --- |
| nome sobre o personagem | não há nome até Session |
| limite de conexões por endereço | entra com login, em Session |
| 1 hora de carga | validação da release, como manda o TDD, seção 8 |
| usar prédios, minas e pesqueiros | Inventory e Skills; aqui são só cenário |

## Assumptions

Decididas pelo agente, sem pergunta ao dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a
mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| visão, velocidade e colisão | 16 quadrados, 2 por tick, atravessam-se | defaults aprovados na fatia World do Design Doc | n |
| tamanho do mapa | 96 por 96 quadrados, com as cinco áreas do tema proposto | atravessar leva cerca de 30 s; todas as fatias cabem sem mudar o formato | n |
| aparência do personagem | um de quatro modelos, pelo id | ainda não há criação de personagem | n |

**Open questions:** as três premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

| Source shows | Product shows | Confirmed |
| --- | --- | --- |
| OPE-4 e TDD 15: medir 30 quadros por segundo em notebook simples nesta fatia | mede chamadas de desenho e triângulos com 100 personagens; os quadros por segundo em vídeo integrado ficam pendentes, porque este ambiente não tem placa de vídeo. Até lá, nada de arte mais pesada que o orçamento do critério 22 | n - pendência com o dono |

## Sources

- Linear OPE-3 e OPE-4 - binding - títulos e linhas das issues
- Linear, Design Doc 18c80772 - binding - fatia World, D1, D5, D6 e o tema em Quest
- Linear, TDD f43294c2 - binding - seções 4, 7, 8, 11 e 15
