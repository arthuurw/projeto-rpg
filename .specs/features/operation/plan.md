# Operation

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD (seção 16, 2026-12-26) ao `plan.md`
**Settled mid-build:** none
**Review:** sent at 07e3602
**Fix pass:** done - os 8 achados: letras partidas na restauração (1), cópia antiga apagada ao ser restaurada (2), banido de depois da cópia (3), aviso preso na tela (4), primeira publicação interrompida (5), retorno na primeira semana (6), relógio do jogador (7), contas ativas (8). Das notas, também: conserto de versão que cai sozinha, cópia de segurança sem depender do envio, ensaio só em banco próprio, Ctrl+C na contagem, itens no aviso do livro-razão, avisos que oscilam, `rclone` no guia
**Break the plan:** round 1 - critical: 5 - high: 7 - restaurar com o jogo no ar duplicava itens: exige o servidor parado e sobe a época (7); cópia ilegível se a máquina sumir: a chave nasce fora dela e o ensaio aceita a cópia enviada (6, 8, 18); reversão apagava o que se jogou na versão nova: só restaura se ela parou no meio da migração (4); entrada fechada matava túmulos: o prazo para e quem jogava reconecta (10); restaurar desfazia exclusão e punição: são refeitas, e a entrada volta fechada (7); publicação interrompida: marca e `--recover` (4); `systemctl stop` não diz se gravou: o servidor marca no banco (3); dia em UTC contava uma noite em dobro: fuso fixo (15); excluir conta mudava o retorno: vira número antes (17); cópia que não sai da máquina não conta como sucesso (6); poda remota, e a última boa nunca é apagada (6); primeira publicação e prova do ensaio com bots (3, 9)

## Problem

O jogo roda só na máquina de quem desenvolve. Não há como publicar uma versão, voltar à anterior, guardar uma
cópia dos dados fora da máquina nem saber que o tick atrasou ou que um item apareceu do nada. Com convidados
jogando, a primeira falha seria descoberta por eles, e a perda não teria conserto.
Evidência: TDD, seções 9 e 10; Design Doc, "Como saberemos que funcionou".

Quando isto for entregue, quem opera publica, reverte e restaura com um comando cada, ensaiados; recebe um
aviso quando algo sai do lugar; e vê quantos convidados voltaram, que é o que decide o alfa.

## Must never

Lista proposta pelo agente, a partir do `AGENTS.md`, de D2 e D8 e das seções 7, 9 e 10 do TDD; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| esta entrega publicar em produção, contratar ou abrir algo a pessoas | só há arquivos e comandos; nada neles aponta para uma máquina, e todo ensaio usa banco e portas próprios desta máquina | 1, 9 |
| publicar por cima de dados sem cópia, ou com cópia que não abre | a cópia é feita com o servidor parado, lida de volta antes de trocar a versão, e sem ela a publicação para | 3, 4 |
| restaurar apagando o que havia, sem querer | restaura só em banco vazio; por cima, só com o nome do banco repetido no comando, e depois de guardar uma cópia do que havia | 7 |
| item em dobro porque o jogo seguiu no ar durante a restauração | a restauração segura a trava do banco (AD-016), recusa se há servidor e sobe a época | 7 |
| voltar no tempo desfazer exclusão de conta ou banimento | o que foi decidido depois da cópia é lido antes e refeito; a entrada fica fechada até alguém abrir | 7 |
| cópias enviadas que ninguém consegue abrir | a chave privada nunca fica na máquina; o guia manda guardá-la em dois lugares e ensaiar com a cópia enviada | 8, 18 |
| duas versões gravando ao mesmo tempo | a trava do banco (AD-016) já recusa a segunda; a publicação espera a primeira terminar com sucesso | 3 |
| cópia com dados pessoais sair da máquina sem cifra | envio sem chave de cifra configurada é recusado | 6 |
| segredo, texto de chat ou nome de jogador em aviso, painel ou registro | avisos e painel levam só número, id de item e tipo de erro; endereço do webhook nunca é registrado | 11, 16 |
| painel acessível de fora | escuta só no endereço local, em porta própria, e recusa pedido que não seja para ele | 15 |

## External behavior

| The plan relies on | Verified | Expires or changes |
| --- | --- | --- |
| Discord: `POST` no endereço do webhook com `content` de até 2.000 caracteres; `204` sem corpo; `allowed_mentions` com `parse` vazio impede menções | doc - `discord/discord-api-docs`, `developers/resources/webhook.mdx`, lido em 2026-12-27 | limite de ritmo responde `429` com `Retry-After`; webhook apagado responde `404` |
| `pg_dump -Fc` lê um retrato consistente e `pg_restore --exit-on-error` para no primeiro erro | test - PostgreSQL 16 real, em `ops/test` | a versão do `pg_dump` não pode ser menor que a do servidor |
| `npm ci --omit=dev` monta as dependências só do servidor | test - pacote montado e posto no ar, em `ops/test` | - |

## Shape

Uma máquina, `systemd`, PostgreSQL e Caddy, porque o TDD fala em um processo e o teto é baixo; contêiner foi
rejeitado por somar uma peça sem resolver nada aqui. Os comandos são TypeScript em `ops/`, como o resto, e
recebem do ambiente como parar e subir o serviço: o mesmo código é ensaiado nos testes, sem `systemd`.

1. in: quem opera roda um comando de `ops/` (new) - confere tudo antes de mexer em algo
2. publicar: avisa os jogadores -> para -> copia o banco -> troca a versão -> sobe -> confere a saúde -> ou volta sozinho
3. `apps/server` (exists) - lê a cada 15 s o aviso de manutenção e as chaves, e os aplica
4. `apps/server` (exists) - a cada minuto mede, soma em `daily_stat` (door 1) e compara com os limites
5. out: aviso no webhook do Discord; painel em porta local

```mermaid
sequenceDiagram
    participant O as quem opera
    participant D as ops
    participant S as apps/server
    participant B as PostgreSQL
    participant W as Discord
    participant T as daily_stat
    O->>D: 1. publicar versao
    D->>B: 2. manutencao em 5 min
    S->>B: 3. le o aviso e mostra aos jogadores
    D->>S: 2. parar, tudo gravado
    D->>B: 2. copia e leitura de volta
    D->>S: 2. subir a versao nova
    alt saudavel
        D-->>O: publicada
    else nao subiu
        D->>S: versao anterior de volta
        D-->>O: revertida, com o motivo
    end
    S->>T: 4. numeros de cada minuto
    S->>W: 5. aviso, se algo sair do limite
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | `007-operation.sql` cria `daily_stat`, `switch` e `maintenance`; nada a preencher |
| domain | o tick passa a dizer quem morreu, por qual monstro, e em que cada um trabalha |
| shared code | `/health` diz a versão - callers (`grep -rn "/health"`): `apps/server/src/server.ts`, testes, `ops/` |
| shared code | excluir conta apaga também as sessões de jogo, como pede a seção 7 do TDD - callers (`grep -rn "deleteAccount"`): `apps/server/src/operator.ts`, testes |
| permissions | com a entrada fechada, só quem já jogava continua, e pode reconectar; o prazo dos túmulos para |

```mermaid
erDiagram
    character ||--o{ play_session : "joga"
```

```mermaid
stateDiagram-v2
    [*] --> Aceitando
    Aceitando --> Espera : 429
    Espera --> Aceitando : depois do Retry-After
    Aceitando --> Apagado : 404, avisos so nos registros
```

New: `daily_stat`, `switch` e `maintenance`, sem relação com personagem: são números, chaves e uma hora. One-way constraints: dia + tipo + chave únicos em `daily_stat` (door 1).

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `GET /health` | - | ganha `version` | `200`, `503`; outro método `405` | qualquer um, sem dado sensível |
| `GET /` na porta de operação | - | painel, atualizado a cada 10 s | `200`, `404`, `421` | quem tem acesso à máquina |
| `WS /ws` | - | mensagem `maintenance` com a hora; `closing` ganha `closed`; `rejected` ganha `switched_off` | `101`, `401`, `403`, `429` | dono da sessão; sem sessão `401`, de outra origem `403` |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| estrutura do banco | `daily_stat(day date, kind text, key text, value bigint)`, chave nos três primeiros; `switch(name, off boolean)`; `maintenance(only_row, at)` | um registro por acontecimento - guardaria o que cada pessoa fez, sem necessidade |
| tipos em `daily_stat` | `death` por monstro, `skill_seconds` por skill, `peak_players`, `new_accounts`, `active_accounts` | - |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-16, publicar, reverter e restaurar um backup (P1)

Do código a uma versão no ar, e de volta.

**Acceptance Criteria**

1. The `package` command SHALL gerar um arquivo único com servidor, cliente construído, dependências de produção, comandos e a versão do código, recusando árvore com mudança não gravada
2. WHEN alguém publica THEN os jogadores SHALL ver a contagem para a manutenção, 5 minutos antes por padrão, também quem entra depois do aviso
3. The deploy SHALL parar a versão atual e só seguir se ela gravou todos; copiar o banco e ler a cópia de volta; trocar a versão; subir; e conferir em até 60 s que `/health` responde com a versão nova
   - qualquer passo antes da troca falha → a versão atual volta ao ar e nada mudou
   - pacote que não passou no ensaio com bots é recusado, salvo pedido expresso
   - primeira publicação, sem versão anterior: se não subir, fica parada e o banco como está
   - interrompida no meio → a próxima recusa e manda recuperar, por comando
4. IF a versão nova não sobe ou uma migração falha THEN the deploy SHALL voltar à versão anterior, conferir a saúde dela e terminar com erro e motivo; a cópia SHALL ser restaurada só se a versão nova parou no meio das migrações, sem ter assumido o banco
5. WHEN alguém reverte por comando THEN a versão anterior SHALL subir sobre o banco como está, porque migração só acrescenta
6. The backup SHALL gerar cópia cifrada quando há chave, conferir que ela abre, enviar por um comando configurado, guardar 14 dias aqui e lá, sem apagar a última boa, e só marcar a hora do último sucesso se ela saiu da máquina; IF há envio sem chave THEN SHALL recusar
7. The restore SHALL recusar servidor no ar e banco com dados, a menos que o nome dele venha repetido; nesse caso SHALL copiar antes o que havia; ao fim SHALL refazer exclusões e punições posteriores à cópia, deixar a entrada fechada e rodar a conferência do livro-razão
8. The rehearsal SHALL restaurar a última cópia, ou uma enviada, com a chave, em um banco descartável, subir o servidor sobre ele, conferir saúde e livro-razão e apagar tudo, sem tocar no banco em uso
9. The stage command SHALL subir a versão empacotada em banco próprio com bots, por 15 minutos por padrão, e reprovar se passar dos alvos do TDD
10. WHEN a entrada ou as trocas são desligadas por comando THEN em até 15 s ninguém mais SHALL entrar, ou trocar, até serem religadas, e quem já joga SHALL continuar

### S2: OPE-17, acompanhar a saúde do servidor e o retorno dos jogadores (P1)

Do número ao aviso.

**Acceptance Criteria**

11. WHEN um dos oito limites da seção 9 do TDD é ultrapassado THEN SHALL sair um aviso com gravidade, número e limite; o mesmo aviso SHALL não se repetir em menos de 1 hora enquanto durar, e SHALL sair um de "voltou ao normal"
12. IF o webhook falha ou pede para esperar THEN o jogo SHALL seguir, e o aviso SHALL ser tentado de novo; sem webhook configurado, os avisos SHALL ficar nos registros
13. The server SHALL conferir o livro-razão ao subir e uma vez por dia, sem segurar o tick; IF há diferença THEN SHALL avisar com quantidade de linhas e itens, sem nomes, e dizer o que fazer
14. IF o processo cai THEN o `systemd` SHALL subi-lo de novo e avisar
15. The panel SHALL mostrar, em porta local: tick, fila de gravação, conexões, memória e disco; e, do jogo, retorno por dias distintos na 2ª semana, retorno no 7º dia, pico diário, vinténs criados e destruídos, mortes por monstro e tempo por skill
16. The panel, os avisos e os registros SHALL não levar nome de jogador, conta, texto de chat ou segredo
17. The numbers SHALL sobreviver a uma queda com perda de no máximo 1 minuto, com o dia contado em `America/Sao_Paulo`, e excluir uma conta SHALL apagar as sessões dela sem mudar os totais nem o retorno
18. The operation guide SHALL dizer, em português, o que o dono precisa contratar e configurar, passo a passo, até a primeira publicação

## Out of scope

| Excluded | Why |
| --- | --- |
| contratar máquina, registrar domínio, criar os aplicativos de login e o webhook, publicar | cabe ao dono (`AGENTS.md`) |
| verificador externo de `/health` | serviço de terceiro, escolha do dono; o guia diz como apontá-lo |
| publicação automática a cada integração | o TDD pede ensaio em teste e aviso antes; decisão do dono |
| chaves de mercado, PvP e chefe | nascem com essas fatias, usando a mesma tabela |

## Assumptions

Decididas pelo agente, sem pergunta ao dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a
mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| sistema da máquina | Linux com `systemd`, Node 22, PostgreSQL 16 e Caddy, sem contêiner | serve a qualquer provedor; a hospedagem não foi escolhida | n |
| envio da cópia | comando livre, como `rclone copy`, com cifra por `age` | não amarra a um fornecedor | n |
| painel | porta local, visto por túnel SSH | o TDD proíbe rota pública de administração | n |
| fuso do dia | `America/Sao_Paulo` | é onde os convidados estão; em UTC, uma noite viraria dois dias | n |
| repetição de aviso | 1 hora | avisar sem virar ruído | n |

**Open questions:** as cinco premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-16 e OPE-17 - binding - títulos e linhas das issues
- Linear, TDD f43294c2 - binding - seções 4.4, 7, 8, 9, 10 e 11
- Linear, Design Doc 18c80772 - binding - "Como saberemos que funcionou", D2, D4 e D8
