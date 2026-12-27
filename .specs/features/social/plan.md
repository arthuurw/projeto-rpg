# Social

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD (seção 16, 2026-12-26) ao `plan.md`
**Settled mid-build:** none
**Review:** sent at 2090eba
**Fix pass:** done - quem sai do mundo encerra a troca, e mudança sem um dos lados não é gravada (1); o destaque fica até a própria pessoa confirmar (2); na segunda etapa a oferta fecha e há botão de voltar (3); o clique confirma o que está na tela (4); a fala guarda a hora em que foi dita (5); o filtro pega letra dobrada (6)
**Break the plan:** round 1 - critical: 2 - high: 4 - a revisão muda também ao trocar de etapa, e qualquer mudança da oferta do outro é destacada (5, 6); excluir conta com sanção em vigor é recusado (22, 23); golpe e outra aba também cancelam, e abrir a troca para o trabalho em andamento (7, 12); fala de conta excluída não é guardada (19); fala espera o banco, e o chat se cala se ele demora (24); denúncia vale para quem já saiu (17)

## Problem

As pessoas se veem, mas não conversam nem negociam. Passar um item a alguém exige largá-lo no chão e
confiar, e não há como apurar nem punir abuso, sem o que o alfa não pode ter gente de fora da equipe.
Evidência: Design Doc, fatia Social; TDD seção 7, "Abuso" e "Dados pessoais".

Quando isto for entregue, a pessoa fala com quem está por perto, troca itens em duas etapas sem risco de
golpe na última hora e denuncia quem abusa; quem opera silencia ou bane por comando.

## Must never

Lista proposta pelo agente, a partir de D1, D2, D3 e D8 e da seção 7 do TDD; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| item ficar com os dois, ou com nenhum | os dois personagens na mesma transação, com tudo que muda travado no `Container` até a resposta | 9, 10, 11 |
| alguém levar menos do que viu ao confirmar | cada confirmação carrega a revisão da oferta que a página mostrava; oferta alterada desfaz as duas, trocar de etapa muda a revisão, e confirmação de revisão antiga é recusada | 5, 6 |
| alguém trocar o que já não tem | enquanto a troca está aberta, nada mexe na mochila dos dois; no fechamento tudo é conferido de novo | 7 |
| texto do chat virar código na página, ou aparecer nos registros do servidor | exibido só como texto; registros levam contagem e id, nunca o texto | 14, 18 |
| mensagem guardada além de 30 dias | apagada ao subir e a cada 6 h | 19 |
| pessoa silenciada ou banida seguir falando ou jogando por reconectar | a sanção é da conta, lida ao entrar e a cada 15 s; conta com sanção em vigor não é excluída sem o operador dizer que aceita a volta | 20, 21, 23 |

## External behavior

None - nenhum terceiro novo é tocado; o PostgreSQL é usado como em Inventory.

## Shape

A troca é regra pura em `packages/rules`, e fecha com o mesmo `Change` de duas pontas que já existe para uma;
entra no sorteio de `conservation.test.ts` e no teste de queda. O chat não passa pelas regras: o servidor
entrega o texto a quem está à vista e o guarda pela conexão comum do banco, porque atraso nele não pode
segurar a fila que grava personagens.

1. a pessoa pede troca, oferece, confirma, fala ou denuncia -> `apps/client` (exists) - envia a intenção
2. `apps/server` (exists) - valida com `packages/protocol` (exists); troca vai ao tick, fala e denúncia não
3. `packages/rules` (exists) - aproxima os dois, mantém ofertas, confirmações e revisão, e fecha com um `Change`
4. `apps/server` (exists) - grava os dois personagens e o livro-razão juntos
5. `apps/server` (exists) - confere silêncio, ritmo e filtro, entrega a fala a quem está à vista e a guarda (door 1)
6. out: `tick` com falas ao redor e, só para os dois, a troca

```mermaid
sequenceDiagram
    participant A as apps/client (Ana)
    participant S as apps/server
    participant P as packages/protocol
    participant R as packages/rules
    participant B as apps/client (Bia)
    A->>S: 1. trocar com Bia
    S->>P: 2. valida
    S->>R: 3. pedido
    S-->>B: Ana quer trocar
    B->>S: aceitar, oferecer
    S-->>A: oferta e revisao
    A->>S: confirmar revisao 4
    B->>S: confirmar revisao 4
    R->>S: 4. mudanca com os dois
    S->>S: uma transacao
    S-->>A: 6. itens trocados
    S-->>B: 6. itens trocados
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `Container` ganha uma mudança para um conteúdo final qualquer, que reusa espaço de quem sai para quem entra |
| shared code | `halt` passa a cancelar troca aberta - callers (`grep -rn "halt("`): `packages/rules/src/world.ts`, `packages/rules/src/death.ts`, `apps/server/src/game.ts`; golpe (`packages/rules/src/combat.ts`) e outra aba (`takeOver` em `apps/server/src/game.ts`) não chamam `halt` e cancelam por conta própria |
| shared code | toda ação sobre a mochila é recusada durante a troca - callers (`grep -rn "applyOwnAction\|eat("`): `packages/rules/src/world.ts` |
| stored data | `005-social.sql` cria três tabelas; nada a preencher |
| readers | excluir conta apaga também as mensagens dela - `apps/server/src/db/accounts.ts` |
| permissions | conta banida não entra em `/ws`; o login continua, para a página poder dizer por quê |

```mermaid
erDiagram
    character ||--o{ chat_message : "escreve"
    character ||--o{ player_report : "denuncia"
    account ||--o{ sanction : "recebe"
```

New: `chat_message`, `player_report` e `sanction`. One-way constraints: nenhuma além das chaves (door 1).

```mermaid
stateDiagram-v2
    [*] --> Pedida : um pede
    Pedida --> Oferta : o outro aceita
    Pedida --> [*] : 30 s, saiu ou recusou
    Oferta --> Oferta : alguem altera, confirmacoes desfeitas
    Oferta --> Conferencia : os dois confirmam e ha espaco
    Conferencia --> Oferta : alguem volta atras
    Conferencia --> Gravando : os dois confirmam
    Oferta --> [*] : andou, golpeado, desconectou ou cancelou
    Conferencia --> [*] : andou, golpeado, desconectou ou cancelou
    Gravando --> [*] : gravou os dois lados, ou nenhum
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `WS /ws` | `intent` ganha `trade`, `offer`, `confirm`, `cancel_trade`, `reopen_trade`; mensagens novas `say` e `report`; `chat_down` entre as recusas | `tick.said`; `you.trade`, `you.asked`; `rejected` ganha `unavailable`, `trading`, `offer_changed`, `muted` (com `until`), `too_fast`, `reported`; `closing` ganha `banned` (com `until`) | `101`, `401`, `403`, `429` | dono da sessão; sem sessão `401`, de outra origem `403` |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| estrutura do banco | `chat_message(id, character_id, x, y, text, at)`, `player_report(id, reporter_id, target_id, reason, at)`, `sanction(id, account_id, kind mute\|ban, expires_at null = sem prazo, lifted_at, created_at)` | sanção no personagem - excluir e recriar escaparia |
| motivo no livro-razão | `trade`, uma linha por item em cada sentido, de personagem para personagem | duas linhas passando pelo jogo - perderia quem deu a quem |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-13, trocar itens com outro jogador (P1)

Do pedido aos itens na mochila do outro.

**Acceptance Criteria**

1. WHEN alguém pede troca a outra pessoa à vista THEN the server SHALL levá-lo até ela, e the page dela SHALL mostrar o pedido, com aceitar e recusar, por 30 s; aceitar SHALL abrir a janela nos dois
2. IF o outro está morto, em combate, em outra troca ou com algo em trânsito THEN SHALL recusar com `unavailable`
3. WHILE a troca está aberta, the page SHALL mostrar os dois lados, com quantidade e valor de referência, e quem já confirmou
4. WHEN alguém oferece ou retira THEN os dois SHALL ver na hora, e SHALL poder oferecer parte de uma pilha
5. WHEN uma oferta muda THEN as confirmações SHALL ser desfeitas, e the page do outro SHALL destacar o que mudou e segurar o botão de confirmar por 2 s, também ao trocar de etapa
6. WHEN os dois confirmam a mesma revisão THEN SHALL passar à segunda etapa, que mostra o resumo e não deixa alterar sem voltar; IF a confirmação é de revisão antiga THEN SHALL recusar com `offer_changed`
   - dois cliques seguidos em confirmar → vale só para a primeira etapa
7. WHILE a troca está aberta, qualquer outra ação sobre a própria mochila SHALL ser recusada com `trading`
8. IF falta espaço para um dos lados THEN SHALL não avançar, e os dois SHALL ver quem precisa liberar espaço; mochila cheia que dá um e recebe um SHALL caber
9. WHEN os dois confirmam a segunda etapa THEN the database SHALL gravar os dois personagens e as linhas `trade` em uma transação, e só então os itens SHALL poder ser usados
10. IF alguém perde a conexão ou anda depois disso THEN a troca SHALL seguir, os dois lados ou nenhum; IF a gravação é recusada THEN tudo SHALL voltar e os dois SHALL ser avisados
11. IF o servidor cair antes, durante ou depois da gravação THEN cada item SHALL estar com um só, e the audit SHALL conferir
12. IF alguém anda, é golpeado, perde a conexão, abre outra aba ou cancela antes disso THEN a troca SHALL terminar sem nada mudar de dono, com aviso ao outro

### S2: OPE-14, conversar por perto e denunciar abuso (P1)

Da fala à sanção.

**Acceptance Criteria**

13. WHEN alguém fala THEN só quem o tem à vista SHALL receber, no tick seguinte, em um balão sobre ele e no histórico da página
14. The page SHALL mostrar fala e nome sempre como texto; the server SHALL recusar vazio e mais de 120 caracteres, e tirar caracteres de controle e de direção
15. The server SHALL trocar por asteriscos as palavras de uma lista em português e inglês, também com acento, maiúscula ou letra repetida, sem mutilar palavras que só as contêm
16. IF alguém passa de 5 falas em 10 s THEN SHALL recusar com `too_fast`
17. WHEN alguém denuncia uma pessoa, por ofensa, trapaça, golpe ou nome THEN SHALL ser guardada, com aviso de recebimento; mais de 5 em 10 min SHALL recusar com `too_fast`; SHALL valer também para quem já saiu de vista ou do jogo
18. The logs SHALL nunca conter texto do chat
19. The database SHALL guardar cada fala, com autor, local e momento, por 30 dias; excluir a conta SHALL apagar as dela, e o que ela disser até a conexão cair não SHALL ser guardado
20. WHEN o operador silencia por comando THEN em até 15 s a pessoa SHALL ser recusada com `muted` e o prazo, também depois de reconectar, até o prazo ou até ser liberada
21. WHEN o operador bane por comando THEN em até 15 s a pessoa SHALL sair do mundo, vendo o prazo, e não SHALL conseguir voltar até ele acabar
22. The operator SHALL listar por comando as denúncias recentes, com as falas do denunciado em volta de cada uma
23. IF o operador exclui uma conta com sanção em vigor THEN o comando SHALL recusar e dizer por quê, a menos que ele confirme com `--lift-sanctions`
24. IF o banco de dados está fora do ar THEN as falas SHALL esperar para ser guardadas; se a mais antiga esperar 10 s, novas falas SHALL ser recusadas com `chat_down`

## Out of scope

| Excluded | Why |
| --- | --- |
| mensagem privada, grupos, amigos, lista de ignorados | fora do MVP no Design Doc |
| moderação ativa, análise jurídica do chat | Design Doc, "Em aberto": bloqueia a abertura do MVP, não o alfa com adultos convidados |
| cancelar trocas antes de publicar versão | Operation (OPE-16); parar o servidor já cancela, porque desconecta os dois |
| painel do operador | o Design Doc pede só comandos |

## Assumptions

Decididas pelo agente, sem pergunta ao dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a
mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| alcance, automação e filtro | os três defaults da fatia Social do Design Doc | aprovados com o documento | n |
| limites de fala e denúncia | 120 caracteres, 5 em 10 s; 5 denúncias em 10 min | folgado para conversar, curto para despejar | n |
| texto guardado | o que a pessoa escreveu, sem os asteriscos | é o que uma denúncia precisa mostrar | n |
| como chamar alguém | botão direito sobre a pessoa ou sobre o nome no histórico | o clique comum continua andando em meio à multidão | n |

**Open questions:** as quatro premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-13 e OPE-14 - binding - títulos e linhas das issues
- Linear, Design Doc 18c80772 - binding - fatias Social e Session, D1, D2, D3 e D8
- Linear, TDD f43294c2 - binding - seções 4.4, 4.6, 7 e 8
