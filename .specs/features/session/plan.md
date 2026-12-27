# Session

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD (seção 16, 2026-12-26) ao `plan.md`
**Settled mid-build:** none
**Review:** sent at 6f66b97
**Fix pass:** done - a posição mais nova fica em memória (achado 1); o comando do operador recusa argumentos a mais (2); uma aba reconectando não passa à frente da nova (3); falha de `/me` aponta o servidor (4); `logout` entra no limite (5); o corpo do provedor não vai ao registro (nota)
**Break the plan:** round 1 - critical: 2 - atrás do proxy todos teriam o mesmo endereço (14); queda do banco matava o processo e perdia o que não fora gravado (20); high: 4 - fantasma ao fechar durante o carregamento (27), nome de conta excluída ocupável e segundo gravador (26, door 2), nomes quase iguais por letras parecidas (8), falta do aviso sobre o outro provedor (1, 10)

## Problem

Quem abre o jogo vira um personagem anônimo, sem nome, que some ao fechar a página. Ninguém volta ao
que era seu, e nada do que as próximas fatias dão ao jogador (itens, experiência) teria onde ficar.
Evidência: Design Doc, fatia Session; TDD, seções 4.4 a 4.6 e 7.

Quando isto for entregue, a pessoa entra com Discord ou GitHub, dá um nome ao personagem e o
reencontra onde parou, mesmo depois de sair, cair ou o servidor reiniciar.

## Must never

Lista proposta pelo agente; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| alguém entrar no personagem de outra pessoa | identidade é o par provedor e id numérico; `state` preso a um cookie do navegador, PKCE, e o personagem vem sempre da sessão, nunca de um campo enviado | 3, 4, 9 |
| outro site agir em nome de quem está logado | cookie `SameSite=Lax`, e todo `POST` e o `/ws` conferem a origem | 12 |
| o banco de dados guardar algo que permita entrar como outra pessoa | só o resumo do token de sessão é gravado; tokens do provedor são descartados após ler o id | 5 |
| dois personagens com o mesmo nome, ou quase | restrição única sobre o nome sem maiúsculas nem acentos | 7 |
| um estado velho desfazer um novo | toda gravação leva versão crescente, e a antiga é recusada pelo próprio `UPDATE` | 19 |
| dois processos gravando o mesmo personagem | trava exclusiva no banco, e toda gravação de posição sai pela conexão que a detém | 20 |
| estranhos entrarem no jogo sem convite | sem `INVITES`, ninguém novo entra | 6 |
| o mundo parar porque o banco está lento | o tick nunca espera gravação | 18 |
| segredo, cookie ou token aparecer nos registros | os registros levam só eventos e ids internos | 13 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| Discord e GitHub fazem o fluxo de código de autorização com `state` e PKCE S256 | doc | documentação do Discord (`developers/topics/oauth2`) e do GitHub lidas em 2026-12-26 (referências do TDD); changelog do GitHub de 2025-07-14, "PKCE support for OAuth and GitHub App authentication", visto em busca em 2026-12-27 |
| a troca do código é um `POST` de formulário em `discord.com/api/oauth2/token` e em `github.com/login/oauth/access_token`; o GitHub responde JSON quando pedido em `Accept` e pode devolver erro no corpo | doc | resultados de busca sobre as documentações, 2026-12-27. O servidor trata como falha qualquer resposta sem `access_token`, seja qual for o status |
| o id estável é `id` em `discord.com/api/users/@me` (escopo `identify`) e em `api.github.com/user` (GitHub App sem permissões) | doc | referências do Design Doc e do TDD, lidas em 2026-12-26. O servidor recusa resposta sem `id` |

Nenhuma chamada real foi feita: não há aplicativos registrados e este ambiente não alcança os
provedores. Os testes usam um provedor falso em `tools/`. O primeiro login real é uma pendência do
dono antes de convidar alguém.

## Shape

Reusa o protocolo, o laço do tick e o `game.ts` de World, que passa a identificar a pessoa pelo
personagem e não pela aba. Regras que mudam resultado (nome válido, chave do nome, onde nascer ou
voltar) ficam em `packages/rules`; identidade e gravação ficam em `apps/server`, testadas contra um
PostgreSQL real.

1. a pessoa escolhe o provedor -> `apps/server` rotas de login (door 1) - `state`, PKCE, troca do código, cria conta e sessão
2. a página pede `/me` -> `apps/server` - responde personagem ou a falta dele; `POST /characters` cria
3. `/ws` -> `apps/server` (exists) - exige sessão e personagem, carrega o estado e chama `game.ts` (exists)
4. `packages/rules` (exists) - põe o personagem onde parou
5. `apps/server` fila de gravação (door 2) - grava a cada 30 s e na saída, fora do tick

```mermaid
sequenceDiagram
    participant C as apps/client
    participant S as apps/server
    participant R as packages/rules
    participant G as game.ts
    participant P as Discord ou GitHub
    participant B as PostgreSQL
    C->>S: 1. GET /auth/github
    S-->>C: 1. redireciona com state e PKCE
    C->>P: 1. autoriza
    P-->>C: 1. volta com code
    C->>S: 1. callback
    S->>P: 1. troca o code e le o id
    S->>B: 1. conta e sessao
    C->>S: 2. GET /me, POST /characters
    C->>S: 3. WS /ws com o cookie
    S->>B: 3. le o personagem
    S->>G: 3. join
    G->>R: 4. poe onde parou
    S->>B: 5. grava a cada 30 s e na saida
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | "jogador" deixa de ser uma conexão anônima por aba e passa a ser o personagem de uma conta |
| stored data | primeiro esquema do banco; nada a migrar |
| readers | `entities` ganha `name`, lido pela página (nomes sobre os personagens) e pelos bots |
| shared code | protocolo 3: `hello` troca `tab` opcional por `tab` e `resume`; `closing` ganha `signed_out` e `no_character` - callers (`grep -rn "MessageSchema\|parseServerMessage\|parseClientMessage\|startServer\|createGameServer"`): `apps/server/src/server.ts`, `apps/client/src/connection.ts`, `apps/server/test/*`, `tools/load/*`, `e2e/*` |

```mermaid
erDiagram
    account ||--o| character : "tem"
    account ||--o{ login_session : "abre"
    character ||--o{ play_session : "joga"
```

New: `account`, `login_session`, `character`, `play_session`. One-way constraints: (`provider`,
`provider_id`) unique, `character.account_id` unique, `character.name_key` unique (door 3).

```mermaid
stateDiagram-v2
    [*] --> Fora
    Fora --> Carregando : /ws com sessao
    Carregando --> NoMundo : estado lido
    Carregando --> Fora : conexao cai
    NoMundo --> NoMundo : outra aba assume
    NoMundo --> Fora : sai, cai ou perde a sessao (grava)
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `GET /auth/{provider}` | - | redireciona ao provedor | `302`, `404`, `429` | qualquer um |
| `GET /auth/{provider}/callback` | `code`, `state` | cookie de sessão e volta a `/`, ou `/?login=<motivo>` | `302`, `404`, `429` | quem começou o login neste navegador |
| `POST /auth/logout` | - | apaga a sessão e o cookie | `204`, `403`, `429` | página da mesma origem |
| `GET /me` | - | `{"character":{"name":"…"}}` ou `{"character":null}`; sem sessão, `{"providers":["discord","github"]}` | `200`, `401` | dono da sessão |
| `POST /characters` | `{"name":"…"}` | `{"name":"…"}` | `201`, `400` `invalid_name`, `401`, `403`, `409` `name_taken` ou `has_character`, `429` | dono da sessão |
| `WS /ws` | `hello`, `intent` | `welcome`, `tick`, `rejected`, `closing` | `101`, `401`, `403`, `429` | sessão válida, da própria origem |
| `GET /health` | - | `{"status":"ok","tick":n}` | `200`, `503` | qualquer um |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| login | OAuth 2.0 código + PKCE; cookie `session` (`__Host-session` em HTTPS), 32 bytes aleatórios, 30 dias, `HttpOnly`, `SameSite=Lax`; banco guarda SHA-256 | token assinado sem estado - não dá para revogar |
| gravação | dependência `pg`; uma conexão detém `pg_try_advisory_lock` e é a única que grava posição e `play_session`; `UPDATE character SET x,y,version … WHERE id=$1 AND version<$2`. O nome só é escrito na criação (`INSERT`) e pela exclusão de conta, que não tocam na posição | gravar pelo pool - um processo que perdeu a trava continuaria gravando |
| esquema | SQL numerado em `apps/server/migrations/`, aplicado na subida, só acrescenta; `name_key` = nome sem acento e em minúsculas, único | ferramenta de migração - uma dependência para o que são dezenas de linhas |
| protocolo 3 | `{"type":"hello","protocol":3,"content":"…","tab":"<uuid>","resume":false}`; entidade `{"id":"p7","kind":"player","x":46,"y":47,"name":"Ana"}`; `closing` `signed_out`, `no_character` | o cliente dizer qual personagem é - identidade não vem do cliente |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-5, entrar e criar o personagem (P1)

A pessoa faz login, escolhe um nome e nasce em Porto Candeia, em português ou inglês.

**Acceptance Criteria**

1. WHEN quem não tem sessão abre o jogo THEN the page SHALL mostrar um botão por provedor configurado, o aviso de que cada provedor é uma conta separada, e nenhum mundo
2. WHEN a pessoa conclui o login e não tem personagem THEN the page SHALL pedir um nome, e ao confirmar SHALL mostrar o mundo com o personagem na praça
3. IF o `state` da volta não for o do cookie deste navegador, já tiver sido usado ou tiver mais de 10 minutos THEN the server SHALL voltar a `/?login=failed` sem criar sessão
4. The server SHALL enviar `code_challenge` S256 na ida e o `code_verifier` correspondente na troca do código
5. The database SHALL guardar de cada conta só o provedor e o id, e de cada sessão só o resumo do token; `SELECT` em todas as tabelas não acha o token do cookie nem o do provedor
6. IF a conta nova não estiver em `INVITES` (`github:123,discord:456`, ou `*`) THEN the server SHALL voltar a `/?login=closed` sem criar conta; sem `INVITES`, o mesmo para qualquer conta nova; conta já criada continua entrando
7. IF o nome já existir, ignorando maiúsculas e acentos, THEN the server SHALL responder `409 name_taken` e a página SHALL dizer que o nome está em uso
   - "Ána" com "ana" existente → 409; dois pedidos simultâneos pelo mesmo nome → um `201` e um `409`
8. IF o nome não tiver de 3 a 16 caracteres, começando por letra, só com `A-Z`, `a-z`, `áàâãäéèêëíìîïóòôõöúùûüçñ` (e maiúsculas), algarismos e espaços simples no meio, THEN the server SHALL responder `400 invalid_name`
   - "Jo" → 400; "João 2" → 201; " Ana", "Ana  B", "Аna" com А cirílico, "Anɑ", "Bjørn" → 400
9. IF a conta já tiver personagem THEN `POST /characters` SHALL responder `409 has_character`
10. IF o provedor recusar, falhar, demorar mais de 10 s ou responder sem id THEN the server SHALL voltar a `/?login=failed` (ou `denied` quando a pessoa recusou), e a página SHALL dizer isso, oferecer os botões de novo e, na falha, avisar que o outro provedor abriria outra conta
11. WHILE a sessão vale the server SHALL reconhecer a pessoa por 30 dias sem novo login, mesmo com o provedor fora do ar
12. IF um `POST` ou o `/ws` vier de outra origem THEN the server SHALL responder `403`; IF o `/ws` vier sem sessão válida THEN `401`
13. The server SHALL não registrar cookie, token, segredo nem `code`
14. IF um endereço fizer mais de 30 pedidos a `/auth/*` ou `/characters` em 1 minuto THEN the server SHALL responder `429`; IF tiver mais de `MAX_CONNECTIONS_PER_ADDRESS` (padrão 8) conexões abertas em `/ws` THEN `429`. O endereço é o da conexão; com `PUBLIC_URL` em HTTPS há um proxy na frente, e vale o último de `X-Forwarded-For`
15. IF `PUBLIC_URL` não for HTTPS nem um endereço da própria máquina THEN the server SHALL não subir
16. The page SHALL mostrar login, criação e erros em português quando o navegador prefere português, e em inglês nos demais, e SHALL mostrar o nome sobre cada personagem visível como texto puro

### S2: OPE-6, sair e voltar no mesmo ponto (P1)

O personagem sobrevive a sair, cair, abrir outra aba e ao servidor reiniciar.

**Acceptance Criteria**

17. WHEN a pessoa sai pelo botão, fecha a página ou cai THEN the server SHALL tirar o personagem do mundo no mesmo instante e gravar a posição; WHEN ela volta THEN SHALL pô-la nesse quadrado
    - quadrado que o mapa novo bloqueou → nasce na praça
18. WHILE o banco está lento ou fora the server SHALL continuar os ticks, repetir a gravação até conseguir e entregar o estado mais novo a quem voltar antes disso; IF o banco estiver fora THEN `/health` SHALL responder `503` e novos pedidos que dependem dele SHALL responder `503`
19. IF uma gravação com versão antiga chegar depois de uma nova THEN the database SHALL ficar com a nova
20. IF um segundo processo subir sobre o mesmo banco THEN it SHALL sair com código 1 sem aceitar conexões; IF o processo perder a conexão que detém a trava THEN it SHALL parar de gravar, guardar o que falta, recusar novas entradas e retomar a trava quando o banco voltar; IF outro processo a tiver THEN SHALL encerrar com código 1
21. WHILE o personagem está no mundo the server SHALL gravá-lo a cada 30 s, de modo que matar o processo perde no máximo esse intervalo; ao subir, SHALL fechar as `play_session` abertas no momento da última gravação
22. WHEN o servidor é encerrado com `SIGTERM` THEN it SHALL gravar todos os personagens antes de sair, esperando até 10 s
23. WHEN a mesma conta entra em outra aba THEN the server SHALL passar o personagem à nova, do ponto em que está, e a antiga SHALL informar que o personagem foi aberto em outro lugar; uma aba que só está reconectando SHALL receber essa informação em vez de tomar o personagem de volta
24. WHEN a pessoa usa "Sair" THEN the system SHALL apagar a sessão, encerrar as conexões dela com `signed_out` e mostrar o login
25. WHEN a sessão expira ou é apagada por fora THEN the server SHALL encerrar a conexão em até 15 s
26. WHEN o operador roda `npm run operator -- delete-account "<nome>"` (ou `--account github:123`, para quem não criou personagem) THEN the system SHALL apagar o id do provedor e as sessões, trocar o nome por `Jogador#<id>`, que ninguém consegue registrar, e manter o id interno
27. IF a conexão cair enquanto o personagem é carregado THEN the server SHALL não o pôr no mundo; IF chegar outro `hello` nesse intervalo THEN SHALL encerrar com 1008

## Out of scope

| Excluded | Why |
| --- | --- |
| permanecer vulnerável ao sair em combate, vida | Combat |
| vincular dois provedores | default do Design Doc: não |
| filtro de palavrões e nomes reservados | Social traz o filtro |
| criação de aparência | o Design Doc pede só o nome |
| aplicativos reais no Discord e no GitHub | o dono registra; aqui ficam as variáveis e o README |

## Assumptions

Decididas pelo agente, sem pergunta ao dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a
mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| regra de nome | 3 a 16, latinas, algarismos e espaços | cobre nomes em português e evita imitação por alfabetos parecidos | n |
| acesso ao alfa | `INVITES` no ambiente, fechado por padrão | default do Design Doc; abrir a pessoas cabe ao dono | n |
| limites por endereço | 30 pedidos por minuto, 8 conexões | folga para uma casa inteira; configurável | n |
| login em HTTP pela rede local | não suportado; `PUBLIC_URL` é HTTPS ou a própria máquina | o cookie de sessão não pode trafegar aberto | n |

**Open questions:** as quatro premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-5 e OPE-6 - binding - títulos e linhas das issues
- Linear, Design Doc 18c80772 - binding - fatia Session, D3 e D4
- Linear, TDD f43294c2 - binding - seções 4.4 a 4.6, 7 e 8
