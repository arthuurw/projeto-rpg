verified_sha: 4eb4e54a6d87684a199a41aaf38b109adf798554
fix_pass_sha: 50a8f481a68d71ad7a8399e4ecd3815f81e2e0ce

# Review: World (OPE-3 e OPE-4)

**Veredito: corrigir antes de integrar.** O pedido central está atendido: duas páginas andam no mesmo mapa 3D e se veem, a câmera gira, o minimapa acompanha, e 100 bots ficam dentro dos alvos de tick e de confirmação. Quatro problemas foram confirmados: uma inundação de quadros de controle escapa do limite de mensagens e atrasa o mundo (Must never, linha 3), a página não abre por endereço de rede sem HTTPS, o resumo do conteúdo não cobre tudo que define o mapa (critério 25; Must never, linha 4), e o endereço impresso pela carga responde `404` se o cliente não foi gerado (critério 17).

Sem tabela de capturas: o plano não tem nenhuma. Sem resposta a conferir: `## Answers` diz `none`.

## Findings

### 1. Quadros `pong` escapam do limite de mensagens, e a conexão nunca é derrubada (Must never, linha 3)

O limite de 60 mensagens em 3 s conta só o evento `message` (`apps/server/src/connection.ts`). Quadros `pong` não passam por ele: a conexão continua no mundo e ocupa o processador enquanto quiser. Quem envia `ping` em rajada é derrubado pela própria biblioteca `ws`; quem envia `pong`, não.

- **Sonda:** servidor real na porta 4221; um cliente TCP entra com `hello` válido e envia `pong` vazio sem parar por 13 s, enquanto outro jogador anda e mede. Repetida com 3 e 20 conexões. Controles: sem ataque, e as mesmas 20 conexões enviando `intent`.
- **Retorno:**

| Ataque | Conexões derrubadas | Maior intervalo entre ticks | Confirmação p95 | Ticks perdidos |
| --- | --- | --- | --- | --- |
| nenhum | - | 601 ms | 401 ms | 0 |
| `pong`, 1 conexão | 0 de 1 | 632 ms | 418 ms | 0 |
| `pong`, 3 conexões | 0 de 3 | 730 ms | 439 ms | 0 |
| `pong`, 20 conexões | 0 de 20 | 1.821 ms | 3.307 ms | 9 |
| `intent`, 20 conexões | 20 de 20 | 698 ms | 439 ms | 0 |

Uma conexão sozinha gastou cerca de 13 s de processador em 13 s, mas atrasou o tick só uns 30 ms; o dano visível aparece com várias.

### 2. A página não abre por endereço de rede em HTTP (OPE-3, "dois navegadores no mesmo mapa")

`apps/client/src/main.ts` usa `crypto.randomUUID()`, que o navegador só oferece em contexto seguro: HTTPS ou a própria máquina. Com `HOST`, que o README documenta, quem abre por outro computador da rede não entra, e o aviso culpa os gráficos 3D. Em `127.0.0.1` funciona, e atrás de HTTPS deve funcionar.

- **Sonda:** `HOST=0.0.0.0 PORT=4222`; a mesma página aberta no Chromium por `http://127.0.0.1:4222/` e por `http://192.0.2.2:4222/`, o endereço de rede desta máquina.
- **Retorno:** no primeiro, "Conectado". No segundo, `TypeError: crypto.randomUUID is not a function` e "Não foi possível carregar o jogo. Verifique se o navegador permite gráficos 3D e recarregue."

### 3. Mapa ou textos diferentes podem ter o mesmo resumo de conteúdo (critério 25; Must never, linha 4)

`CONTENT_VERSION` resume só `map.json`. Ficam fora os textos e a tabela `TERRAINS` de `packages/content/src/map.ts`, que decide onde se anda. Uma página aberta antes de uma mudança nessa tabela continuaria aceita com um mapa diferente do servidor. O AD-009 diz que o resumo cobre tudo. Só aparece quando uma dessas partes mudar sem mudar `map.json`.

- **Sonda:** cópia descartável de `packages/content` com `mud` e `seabed` bloqueados e o nome de "A Vazante" trocado.
- **Retorno:** o mesmo `3f3a24b3e01884b6` nos dois, com 5.709 quadrados livres no original e 4.488 na cópia. O servidor compara apenas esse valor, então aceitaria a página.

### 4. O endereço impresso pela carga responde `404` quando o cliente não foi gerado (critério 17)

`npm run load` não gera a página nem avisa que ela falta, e o README não diz que é preciso. Em um clone novo, o endereço "watch at" não abre o jogo, e o comando sai com 0.

- **Sonda:** `STATIC_DIR` apontando para uma pasta inexistente, para imitar um clone sem `dist`; `npm run load -- --bots 3 --seconds 5 --port 4230`; `curl` no endereço impresso.
- **Retorno:** `HTTP/1.1 404 Not Found`, `{"error":"not_found"}`; saída 0.

## Notes

O que foi verificado e passou:

- Suíte de testes: 110 de 110; `playwright test`: 9 de 9; `npm run build` sem erro.
- Carga com 50 bots por 20 s: tick p95 de 12,74 ms, confirmação p95 de 582 ms, nenhum tick perdido, nenhuma queda, saída 0.
- Carga com 100 bots por 62 s: tick p95 de 23,87 ms, confirmação p95 de 591 ms, 3,42 KiB/s por jogador, nenhum tick perdido, nenhuma queda, saída 0.
- Carga com 100 bots juntos na praça por 20 s: tick p95 de 13,85 ms, saída 0.
- 101 personagens à vista: 120 chamadas de desenho e 516.324 triângulos.
- Caminho: 3.600 pares sorteados contra uma busca independente; todos no quadrado livre mais próximo, pelo menor caminho, sem quina cortada.
- Visão: 30 amostras com um jogador se afastando até sair do alcance, nenhuma divergência do limite de 16.
- Ordens: destino fora do mapa recusado sem parar o trajeto; de duas ordens no mesmo tick, só a última foi aplicada; número inválido e segundo `hello` encerrados com 1008.
- Protocolo 1 e conteúdo diferente: `version_mismatch` antes de entrar.
- Mesma aba no meio do trajeto: mesmo personagem, que continua andando; conexão antiga encerrada com `session_taken`.
- Tela com duas páginas: andar, ver o outro, vê-lo sumir ao sair, girar com o botão do meio, limites da roda, minimapa e nome da região; andar até o cais e clicar no mar leva à beira do píer.
- Queda silenciosa, com as mensagens cortadas no navegador: cena mantida com o aviso por cima; voltou sozinha, com o mesmo personagem e sem fantasma.

Observações menores, sem sonda dedicada:

- A marca do destino some em 1 s, antes do fim de trajetos longos, e fica no ponto clicado, não no destino real; no clique no mar ela não apareceu.
- A frente do mercado passa da área bloqueada: em 53,47 o personagem fica encostado nas caixas ou dentro delas.
- Pela leitura, um tick que chegue pouco depois de 600 ms deixa o personagem parado por um quadro e reinicia a animação de corrida; não medido.
- Sem conexão, o clique ainda mostra a marca do destino, embora a ordem seja descartada.
- Se um bot for recusado ao entrar, `tools/load/main.ts` sai sem encerrar o servidor que iniciou.
- A carga só mede intenções confirmadas; uma que nunca recebesse confirmação não contaria como falha.
- `credits.test.ts` olha só `src/assets` e `public`, e uma lista fixa de extensões; arte fora disso passaria sem crédito.

Não verificado:

- 30 quadros por segundo em notebook com vídeo integrado: aqui o desenho é por software (2 a 11 quadros por segundo). O alvo do pedido segue sem medição, como o plano declara.
- `npm run lint` e `typecheck` isolados: `npm run check` chegou aos testes, mas não guardei o código de saída.
- Integração contínua no GitHub: li o passo de carga em `ci.yml`, não vi uma execução.
- Licença CC0 na fonte: conferi só `CREDITS.md`, não os repositórios do KayKit.
- Semelhança com o RuneScape: nada chamou atenção nos nomes e telas que vi, mas não comparei com os mapas originais.
- Navegadores além do Chromium, telas de toque, visita à mina, ao charco e à Vazante pela tela, e carga de 1 hora (fora do escopo).
