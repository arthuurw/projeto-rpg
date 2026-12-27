verified_sha: 7ad6b2bfc4b619ebef65965ec0c2ebf801512123
fix_pass_sha: 159240c133e3f31c7575010a6a9858c7dd4d2cee

# Review: Base (OPE-2)

**Veredito: corrigir antes de integrar.** O pedido central está atendido: a página conecta, mostra "Conectado" e o tick sobe, e ela se recupera de queda, silêncio e reinício. Três problemas foram confirmados: uma conexão recusada pode impedir o servidor de encerrar (critério 12), a integração contínua do pull request está vermelha (critério 19), e pedidos HTTP que oferecem `Upgrade` recebem `404` (critério 11).

Sem tabela de capturas: não existe `.specs/features/base/captures/`, e o plano não cita nenhuma. Também não há resposta a conferir: `## Answers` diz `none`.

## Findings

### 1. Uma conexão recusada em `/ws` pode impedir o servidor de encerrar e segura um descritor (critério 12; Must never, linha 3)

`refuseUpgrade` (`apps/server/src/server.ts`) chama `socket.end()` e nunca destrói o socket. O servidor HTTP do Node aceita conexão meio aberta; se o outro lado não fechar a parte dele, o socket fica preso. Em `stop()`, `http.close()` espera por ele, e nada o derruba: ele não está em `sockets.clients`, e `closeAllConnections()` não alcança socket que já passou por upgrade. A mesma função atende as recusas `403`, `404` e `503`; só o `403` foi exercitado. Qualquer cliente anônimo provoca isso.

- **Sonda:** processo real na porta 4110; 50 pedidos de upgrade com `Origin: https://evil.example`, de um cliente TCP que não fecha o seu lado; espera de 20 s; SIGTERM.
- **Retorno:** `403` nos pedidos; descritores do processo de 22 para 72, ainda 72 após 20 s; depois do SIGTERM, `server.stopping` sem `server.stopped`, e o processo seguia vivo após 15 s (encerrado com SIGKILL). O esperado era sair com 0 em até 5 s.
- **Controle:** sem essas conexões, saiu com 0 em 10 ms. Com clientes que fecham o seu lado, os descritores voltaram a 22 e a saída foi normal.

### 2. A integração contínua do pull request está vermelha por um falso segredo (critério 19)

O job `security` falha em "Leaked secrets". O `gitleaks` acusa `generic-api-key` em `apps/server/test/server.test.ts:125`, no commit `16915de`: é o `Sec-WebSocket-Key` de exemplo, que decodifica para "the sample nonce". Não há segredo vazado.

A varredura lê o histórico inteiro, então trocar o texto em um commit novo não basta: é preciso uma exceção para esse achado ou reescrever o commit. Se ele entrar em `main` como está, as execuções seguintes também falham.

- **Sonda:** execução 52039324442 do pull request #2, em `7ad6b2b`, e o mesmo `gitleaks` 8.30.1 em um clone descartável.
- **Retorno:** no GitHub, `check` passou e `security` falhou com `leaks found: 1`; no clone, o mesmo achado, com saída 1.

### 3. Pedido HTTP comum que oferece `Upgrade` recebe `404`, inclusive em `/health` (critério 11)

O tratador de `upgrade` recusa tudo que não seja `/ws`, mas o Node lhe entrega qualquer pedido com `Connection: Upgrade`, inclusive o de clientes que oferecem HTTP/2 (`Upgrade: h2c`) e aceitariam a resposta em HTTP/1.1. Um verificador externo desse tipo veria o servidor fora do ar. Gravidade baixa: navegadores não fazem isso.

- **Sonda:** `curl -si --http2 http://127.0.0.1:4111/health`, contra o mesmo pedido sem `--http2`.
- **Retorno:** `404 Not Found` com `--http2`; `200 {"status":"ok","tick":1}` sem.

## Notes

O que foi verificado e passou:

- `npm ci && npm run check` em clone limpo: saída 0, 54 testes; `npm run e2e`: 3 de 3; `npm audit` de produção: 0 vulnerabilidades.
- Página em pt-BR a 1280x720: "Conectado", tick de 0 a 5 em passos de cerca de 600 ms.
- Processo parado por 5 s (SIGSTOP): um tick ao voltar e os seguintes a cada 600 ms, sem rajada.
- Silêncio do servidor: a página mostrou a queda após cerca de 10 s e voltou sozinha.
- Servidor fora do ar: novas tentativas após 1, 2, 4, 8, 10 e 10 s; voltou a "Conectado" quando ele subiu.
- Versão incompatível a 360x640, com a resposta do servidor simulada no navegador: aviso e botão "Recarregar" cabem na tela.
- `npm run dev`: servidor e página sobem e conectam pelo proxy; a recarga ao editar não foi exercitada, para não alterar o código.
- As versões fixadas das ações do GitHub e a soma do `gitleaks` conferem com as publicadas.

Observações menores, sem sonda dedicada:

- `npm run dev`: SIGTERM só no processo `scripts/dev.ts` deixou o `vite` órfão (visto ao encerrar o ambiente); com Ctrl+C o terminal avisa o grupo todo.
- `npm run dev` com `PORT` diferente de 3000: o proxy em `vite.config.ts` continua apontando para 3000.
- O console mostra um erro de CSP ao abrir a página, provavelmente o teste de `new Function` do Zod; a página funciona.
- CSP sem `connect-src` explícito: navegadores antigos podem não aceitar `ws:` como `'self'`; só o Chromium foi testado.
- Pausa maior que um intervalo, mas com atraso menor que 600 ms sobre o tick previsto: o tick seguinte vem em menos de 600 ms, pela grade do critério 3; o critério 4 lido ao pé da letra pediria realinhar.
- Os ticks perdidos são contados, mas nada os registra nem expõe; o TDD 9 pede alerta sobre ticks atrasados.
- A origem é comparada só com o `Host`: não distingue `http` de `https` nem barra DNS rebinding; rever quando houver sessão.
- `ALLOWED_ORIGINS` exige texto idêntico: barra final ou maiúscula faz a origem ser recusada sem aviso.
- Depois do `hello`, mensagens extras do cliente são ignoradas sem limite de volume; o TDD 7 pede encerrar volume anormal, e o plano não cobre.
- Ao tentar de novo, a página mantém "Sem conexão. Tentando de novo…"; o diagrama do plano passa por Connecting, mas o critério 10 está atendido.
- `concurrency` em `main`: commits em sequência rápida podem cancelar uma execução que ainda esperava na fila.
