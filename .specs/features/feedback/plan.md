# Feedback

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD ao `plan.md`; a fatia foi pedida pelo dono em 2026-12-27, com as palavras registradas no Design Doc
**Settled mid-build:** none
**Review:** sent at a784345
**Fix pass:** done - os 6 achados: envio diz de qual conta é, e a troca de conta em outra aba é recusada (1); login expirado leva a `/opiniao`, que diz que nada foi enviado e guarda o texto (2); "Sair" tem prazo, e o mundo para de ser desenhado (3); versão desconhecida aparece como tal (4); emoji e tabulação ficam como foram escritos (5); rascunho não enviado é mostrado antes de sair (6). Das notas, também: `@` e endereços neutralizados, resposta perdida no caminho, teclado, janelas atrás do formulário, endereço com acento ou barra
**Break the plan:** round 1 - critical: 1 - high: 6 - formulário que não leu a resposta do dia a apagava: só envia depois de ler, e o envio diz em qual resposta se baseou (3, 4); rascunho passava ao próximo no mesmo computador: preso à conta e apagado ao sair (7); "Sair" deixava o personagem parado e exposto: sai do mundo antes de oferecer (5); restaurar cópia sem a tabela desfazia exclusões: migra antes, corrigido em Operation (11); opinião sobrevivia à exclusão feita por versão antiga: a limpeza a apaga e o relatório a ignora (11); nome da versão traz data: o relatório diz só se é a atual (9, 12); comentário posterior tirava a nota do resumo: vale a última de cada pergunta (9)

## Problem

O alfa decide pelo número de convidados que voltam, e o número não diz por quê. Hoje não há onde o convidado
conte o que achou, e quem desistiu, que é quem mais tem a ensinar, não volta ao jogo para responder.
Evidência: Design Doc, "Feedback" e "Como saberemos que funcionou".

Quando isto for entregue, o convidado responde em menos de um minuto, no jogo ou em uma página própria, e o
dono lê as respostas sem saber de quem são.

## Must never

Lista proposta pelo agente, a partir do Design Doc e das seções 7 e 9 do TDD; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| opinião com nome ou conta no relatório | a consulta do relatório não lê nome, conta, provedor nem dia; ordem sorteada; tempo de jogo só em quatro faixas | 9 |
| texto de opinião em registro, ou para outro jogador | nenhuma rota devolve opinião alheia; falha registra só o código do erro | 4, 8 |
| ordem escrita por jogador virar trabalho de agente | todo texto livre sai em citação, linha a linha, com marcação neutralizada, sob um aviso de que é dado | 10 |
| formulário imposto a quem quer sair | "Agora não" sai na hora; se o jogo não souber em 2 s se deve oferecer, sai sem oferecer | 5, 6 |
| texto escrito se perder | rascunho fica na aba até o envio dar certo, inclusive se o login expirar | 7 |
| um convidado apagar ou ler a opinião de outro | a conta vem da sessão de login, nunca do pedido; envio só da própria página; o rascunho é da conta, e some ao sair | 4, 7 |
| resposta já enviada ser apagada por um formulário que não a mostrou | o envio diz em qual resposta se baseou, e o servidor recusa se ela mudou | 3 |
| personagem parado no mundo enquanto a pessoa responde achando que saiu | "Sair" tira do mundo antes de oferecer | 5 |

## External behavior

none - nada fora do que o jogo já usa

## Shape

HTTP com a sessão de login, como manda o Design Doc, e não o canal do jogo: a página própria não entra no
mundo. O mesmo formulário (`feedback-form.ts`) serve à janela do jogo e à página; duplicá-lo foi rejeitado.

1. in: `apps/client` (exists) - botão "Dar opinião", ou "Sair" depois de 20 min no dia
2. in: página `/opiniao` (new) - só login e formulário
3. `apps/server` (exists) - lê e grava a opinião do dia, com limite por conta
4. out: `operator feedback` (new) - relatório para o dono publicar

```mermaid
sequenceDiagram
    participant C as apps/client
    participant P as /opiniao
    participant S as apps/server
    participant D as PostgreSQL
    participant O as operator feedback
    C->>S: 1. ler a opiniao de hoje, e se deve oferecer
    P->>S: 2. o mesmo, sem entrar no mundo
    S->>D: 3. gravar, uma por conta e dia
    alt falhou
        S-->>C: aviso, com o texto intacto
    end
    O->>D: 4. respostas sem dono
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | `008-feedback.sql` cria `feedback`; `play_session.version` guarda a versão jogada, vazia nas antigas; `account.feedback_declined_on` |
| shared code | login volta para a página de onde partiu, só entre `/` e `/opiniao` - callers (`grep -rn "startLogin"`): `apps/server/src/auth.ts`, `apps/client/src/entry.ts` |
| shared code | excluir conta apaga as opiniões dela - callers (`grep -rn "deleteAccount"`): `apps/server/src/operator.ts`, `ops/database.ts`, testes |
| shared code | limpeza a cada 6 h apaga opinião com mais de 12 meses - callers (`grep -rn "ERASE_EVERY_MS"`): `apps/server/src/server.ts` |

```mermaid
erDiagram
    account ||--o{ feedback : "opina"
    character ||--o{ play_session : "joga"
```

New: `feedback`. One-way constraints: conta + dia únicos; ao menos uma resposta (door 1).

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `GET /feedback` | - | a opinião de hoje e `offer` | `200`, `401` | dono da sessão; sem sessão `401` |
| `POST /feedback` | `fun`, `return`, `liked`, `disliked`, todas opcionais | - | `204`, `400`, `401`, `403`, `409`, `429`, `503` | dono da sessão; sem sessão, ou com a de outra conta, `401`, de outra origem `403` |
| `POST /feedback/decline` | - | - | `204`, `401`, `403`, `503` | dono da sessão; sem sessão `401`, de outra origem `403` |
| `GET /opiniao` | - | página | `200` | quem quiser; sem login, `401` de `/feedback` e a página pede o login |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| estrutura do banco | `feedback(account_id, day date, fun smallint, will_return text, liked text, disliked text, version text, at timestamptz)`, chave em conta + dia | sem conta na tabela - impediria substituir a do dia e apagar na exclusão |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-23, o convidado diz o que achou (P1)

Do botão ao banco.

**Acceptance Criteria**

1. WHEN o jogador clica em "Dar opinião" THEN o formulário SHALL abrir com as quatro perguntas do Design Doc sem tirar o personagem do mundo
2. The form SHALL aceitar qualquer pergunta em branco, exigir ao menos uma resposta, avisar que o anonimato é parcial e dizer por quanto tempo a resposta fica
3. WHEN a pessoa responde de novo no mesmo dia THEN o formulário SHALL trazer o que ela já tinha escrito, e o envio SHALL substituir a resposta do dia; IF o que ela escreveu não pôde ser lido, ou mudou em outro lugar, THEN nada SHALL ser enviado por cima, e o formulário SHALL juntar os dois textos
4. The server SHALL recusar texto acima de 1.000 caracteres, nota fora de 1 a 5, envio de outra origem, sem login ou acima do limite por conta; e SHALL não registrar o texto
5. WHEN alguém clica em "Sair" depois de 20 minutos jogados no dia, sem ter respondido nem recusado hoje THEN o personagem SHALL sair do mundo e o formulário SHALL ser oferecido, e "Agora não" SHALL sair na hora e valer pelo dia
6. IF o servidor não responde em 2 s se deve oferecer THEN "Sair" SHALL sair sem oferecer
7. IF o envio falha ou o login expirou THEN o formulário SHALL avisar, manter o texto e permitir tentar de novo; quem sai com texto não enviado SHALL vê-lo antes, e só perdê-lo se disser "Agora não"
8. The page `/opiniao` SHALL mostrar as mesmas perguntas só com o login, sem entrar no mundo, e voltar a ela depois do login

### S2: OPE-23, o dono lê as respostas (P1)

Do banco ao relatório.

**Acceptance Criteria**

9. The report SHALL trazer resumo das notas e da intenção de voltar, pelo que cada pessoa disse por último em cada pergunta, e cada resposta com faixa de tempo de jogo e se a versão jogada é a atual, sem nome, conta nem dia, em ordem sorteada
10. The report SHALL sair em Markdown com todo texto livre em citação, sem que quebra de linha ou marcação escape dela, e avisar no topo que aquilo é dado e não instrução
11. The answers SHALL ser apagadas depois de 12 meses ou com a exclusão da conta
12. The answer SHALL guardar a versão da última vez que a pessoa jogou, e não a que está no ar quando ela responde

## Out of scope

| Excluded | Why |
| --- | --- |
| recompensa por responder | Design Doc, default 4 |
| enviar o endereço aos convidados e publicar o relatório no Linear | cabe ao dono |
| responder a quem opinou | o relatório não sabe quem é |

## Assumptions

Os quatro defaults do Design Doc foram aprovados com ele. As decisões abaixo são do agente, sem pergunta ao
dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| endereço da página | `/opiniao` | curto para ditar e mandar por mensagem | n |
| limite de envios | 5 por minuto por conta | sobra para corrigir, não para encher o banco | n |
| faixas de tempo | até 1 h, 1 a 3 h, 3 a 10 h, mais de 10 h | úteis sem apontar uma pessoa | n |

**Open questions:** as três premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-23 - binding - título e linha da issue
- Linear, Design Doc 18c80772 - binding - "Feedback" e "Como saberemos que funcionou"
- Linear, TDD f43294c2 - binding - seções 4.6, 7 e 9
