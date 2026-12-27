# Base

**Approved**: plano não apresentado ao dono. A construção se apoia no `AGENTS.md`, que estende a aprovação do TDD (seção 16, 2026-12-26) ao `plan.md`
**Settled mid-build:** none
**Review:** sent at 6c6e1cf
**Fix pass:** done - recusa de conexão passa a destruir o socket; `/health` responde a quem oferece upgrade; a chave de exemplo da RFC 6455 foi liberada na varredura de segredos
**Break the plan:** round 1 - critical: 0 - high: 3, todas viraram critério: tratador de erro em toda conexão (14), arquivos fora do cliente (15), conexão que morre calada (16, 17)

## Problem

O repositório só tem documentos e skills. Ninguém consegue abrir o jogo, e nenhum agente consegue
provar que uma mudança funciona: não há servidor, página, teste nem verificação automática antes
de integrar. Toda fatia seguinte pagaria esse custo e escolheria sozinha como conectar e testar.
Evidência: TDD, seção 6, fase 0; a fonte não traz outra.

Quando isto for entregue, quem abrir a página vê o servidor vivo, com o tick subindo, e cada pull
request mostra sozinho se quebrou algo.

## Must never

Lista proposta pelo agente; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| outra página da internet abrir conexão em nome do visitante | conferência de `Origin` antes do upgrade, em `apps/server` | 7 |
| uma pausa do processo fazer o mundo correr acelerado depois | realinhamento do relógio em `tick-loop` (AD-005) | 4 |
| uma conexão malformada ou gigante derrubar o servidor | esquema Zod, limite de 4 KiB por mensagem e tratador de `error` em todo socket, antes e depois do upgrade | 6, 8, 14 |
| entregar um arquivo de fora do cliente gerado, como um `.env` | caminho resolvido e conferido dentro da pasta, em `static-files` | 15 |
| código com teste vermelho parecer pronto | integração contínua em todo pull request; o plano gratuito do GitHub não bloqueia o merge, então quem integra confere | 19 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| o Node 22.21+ executa TypeScript apagável sem opção de linha de comando | test | `npm run e2e` sobe o servidor com `node src/main.ts` |
| o navegador envia `Origin` no pedido de WebSocket e o script da página não pode alterá-lo | doc | https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Origin |
| `ws` encerra com 1009 a mensagem acima de `maxPayload` e também emite `error`, que derruba o processo se ninguém escutar | test | `apps/server/test/server.test.ts` |
| o navegador não avisa quando a rede some sem fechar a conexão | sandbox | 2026-12-27: Chromium por um proxy que emudeceu; após 90 s, `readyState` ainda era 1 e não houve `close` |
| `ws` espera 30 s por quem não responde ao encerramento | sandbox | 2026-12-27: saída medida em 30.002 ms; por isso o servidor força o fim após 2 s |

## Shape

Não há código a reutilizar: esta é a primeira fatia. As regras que mudam resultado (cadência do
tick, validação do aperto de mão, reconexão) ficam em módulos sem rede nem DOM, cobertos por testes
de unidade; o fluxo completo é coberto no navegador.

1. o navegador abre a página -> `apps/client` (door 2) - conecta em `/ws` e envia `hello` com a versão do protocolo
2. `apps/server` (door 2) - confere a origem, valida `hello` com `packages/protocol` (door 1) e responde `welcome`
3. `tick-loop` (new) - a cada 600 ms avança o número do tick e avisa quem escuta
4. `apps/server` (door 2) - envia `tick` a cada conexão que já recebeu `welcome`
5. out: `apps/client` (door 2) mostra a situação da conexão e o número do tick

```mermaid
sequenceDiagram
    participant C as apps/client
    participant S as apps/server
    participant P as packages/protocol
    participant T as tick-loop
    C->>S: 1. hello
    S->>P: 2. valida hello
    S-->>C: 2. welcome
    T->>S: 3. tick n
    S-->>C: 4. tick n
    Note over C: 5. mostra n
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| shared code | none - nothing existing changes |

Data: none - o PostgreSQL entra com Session, a primeira fatia que grava algo.

```mermaid
stateDiagram-v2
    [*] --> Connecting
    Connecting --> Online : welcome
    Connecting --> Offline : falha, queda ou 10 s de silencio
    Online --> Offline : queda, manutencao ou 10 s de silencio
    Offline --> Connecting : espera terminou
    Connecting --> Outdated : closing version_mismatch
    Outdated --> [*] : a pessoa recarrega
```

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `GET /health` | nada | `status`, `tick` | `200`, `503` | anyone |
| `GET /` e arquivos do cliente | caminho | página e arquivos | `200`, `404`, `405` | anyone |
| `WS /ws` | `hello` | `welcome`, `tick`, `closing` | `101`, `403` | páginas da mesma origem ou listadas em `ALLOWED_ORIGINS`; as demais recebem `403` |

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| envelope do protocolo | JSON com `type`; `{"type":"hello","protocol":1}`, `{"type":"welcome","tick":1234,"tickMs":600}`, `{"type":"tick","tick":1235}`, `{"type":"closing","reason":"version_mismatch"}`; razões `version_mismatch` e `maintenance` | formato binário - ilegível para agentes e contribuidores, sem ganho medido para 50 jogadores |
| organização do repositório | npm workspaces: `packages/protocol`, `apps/server`, `apps/client` | um pacote só - nada impediria o cliente de importar código do servidor |
| dependências | `ws`, `zod`; `vite`, `vitest`, `typescript`, `@biomejs/biome`, `@playwright/test` no desenvolvimento | framework HTTP - são poucas rotas simples no MVP inteiro |
| licença | `LICENSE` com AGPL-3.0 (`AGPL-3.0-only`) | nenhuma licença - contradiz D6 |

- Nothing else in this change is hard to reverse

## Criteria

### S1: A página conecta e mostra o tick (P1)

Quem abre a página vê "Conectado" e o tick subindo; se o servidor cair e voltar, a página se recupera.

**Acceptance Criteria**

1. WHEN alguém abre a página com o servidor no ar THEN the system SHALL mostrar "Conectado" e o número do tick recebido em `welcome`
2. WHEN o servidor envia `tick` THEN the page SHALL trocar o número mostrado pelo número recebido
3. The server SHALL executar um tick a cada 600 ms, com números consecutivos, sem acumular o tempo gasto no próprio tick
   - tick que gasta 100 ms → o próximo começa 600 ms após o início previsto do anterior, não 700 ms
4. IF o processo ficar parado por mais de um intervalo THEN the server SHALL executar um único tick, contar os intervalos perdidos e realinhar os seguintes
   - parado por 3000 ms → 1 tick imediato, perdidos somados, e o seguinte 600 ms depois
5. WHEN chega `hello` com a versão atual THEN the server SHALL responder `welcome` com `tick` e `tickMs`, e só depois enviar `tick`
6. IF a primeira mensagem não for um `hello` válido, ou não chegar em 5 s THEN the server SHALL encerrar com o código 1008, sem enviar `welcome`
   - texto que não é JSON, JSON sem `type`, `hello` sem versão, quadro binário → 1008
7. IF o pedido de `/ws` vier sem `Origin`, ou com origem diferente do `Host` e fora de `ALLOWED_ORIGINS` THEN the server SHALL recusar com `403`
8. IF uma mensagem passar de 4 KiB THEN the server SHALL encerrar aquela conexão com 1009 e manter as demais
9. IF `hello` trouxer outra versão THEN the server SHALL enviar `closing` com `version_mismatch` e encerrar, e the page SHALL mostrar o aviso para recarregar com um botão "Recarregar", sem reconectar sozinha
10. IF a conexão cair THEN the page SHALL mostrar "Sem conexão. Tentando de novo…" e tentar outra vez após 1, 2, 4, 8 e então a cada 10 s, voltando a "Conectado" quando conseguir
11. WHEN alguém consulta `/health` THEN the server SHALL responder `200` com `status` `ok` e o tick se o último tick começou há no máximo 3 s, e `503` com `status` `stalled` caso contrário
12. WHEN o processo recebe SIGTERM ou SIGINT THEN the server SHALL enviar `closing` com `maintenance`, encerrar as conexões e sair com código 0 em até 5 s
13. The page SHALL mostrar os textos em português quando o idioma preferido do navegador começar por `pt`, e em inglês nos demais casos
14. IF uma conexão for cortada durante a recusa ou enviar um quadro WebSocket inválido THEN the server SHALL encerrar só aquela conexão e seguir atendendo as demais
15. IF o caminho pedido sair da pasta do cliente ou não puder ser decodificado THEN the server SHALL responder `404` e seguir no ar
   - `/../.env` e `/%2e%2e%2f.env` → 404; `/%E0%A4%A` → 404
16. IF a página passar 10 s sem receber mensagem, conectando ou conectada, THEN the page SHALL tratar como queda, conforme o critério 10
17. IF uma conexão não responder ao ping enviado a cada 15 s até o ping seguinte THEN the server SHALL encerrá-la

### S2: Cada mudança é verificada sozinha (P1)

Quem abre um pull request vê se ele quebrou algo, com os mesmos comandos que roda na própria máquina.

**Acceptance Criteria**

18. WHEN alguém roda `npm ci && npm run check` em um clone limpo THEN the system SHALL conferir formato, tipos e testes de unidade e integração, e sair com código diferente de 0 se algum falhar
19. WHEN um pull request é aberto ou `main` recebe um commit THEN the system SHALL rodar no GitHub Actions `npm run check`, o build do cliente, o teste no navegador, a varredura de segredos e a de vulnerabilidades altas em dependências de produção
20. WHEN alguém roda `npm run dev` THEN the system SHALL subir servidor e página com recarga automática

## Out of scope

| Excluded | Why |
| --- | --- |
| PostgreSQL e a parte de banco em `/health` | nada é gravado até Session |
| cena 3D | OPE-3 |
| login | OPE-5 |
| publicação em servidor | OPE-16; publicar cabe ao dono |

## Assumptions

Decididas pelo agente, sem pergunta ao dono, sob a regra do `AGENTS.md` "Decisão que faltar: tome a
mais fácil de reverter". Por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| versões das peças | as estáveis de hoje, fixadas no `package-lock.json`; Playwright 1.63.0, a do navegador deste ambiente | o TDD 4.1 deixa a versão para a spec | n |
| idioma do cliente | o do navegador, sem seletor | mais fácil de reverter | n |

**Open questions:** versões das peças e idioma do cliente - decididos pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-2 - binding - "Esqueleto do projeto de ponta a ponta, com testes e integração contínua. TDD, seção 4."
- Linear, TDD f43294c2 - binding - seções 4, 6, 7 e 8
- Linear, Design Doc 18c80772 - binding - D1, D5, D6 e o comportamento de versão incompatível em World
