verified_sha: b4abb0dd20583511fd4eb9ca1670ca273f0c261a
fix_pass_sha: 33b64618ecb44a158a3d111874f3fba7ab94b373

# Revisão: Inventory (OPE-7, OPE-8)

## Verdict

**Corrigir antes de integrar.** O caminho normal faz o que o pedido e o plano pedem, no navegador e no
banco, e nenhuma sondagem duplicou item. Três caminhos de falha contrariam D8 ou os critérios 15, 17 e 18.
Os três exigem banco recusando ou atrasado.

Conferido no navegador, com duas pessoas (pt e en) e o servidor real: vestir, arrastar, depositar, sacar,
comprar, vender, largar, visibilidade aos 60 s, a outra pessoa pegar as moedas (25 + 8 = 33), arma na mão
vista por ela e recusa com motivo.
`npm run check` passou (298 testes). `npm run e2e` e `npm run load` não foram rodados.

Todas as sondagens usaram bancos descartáveis criados por `tools/game-server.ts`. Os scripts estão em
`/tmp/claude-0/s/259234751017/scratchpad/review-inventory/`.

## Findings

### 1. Gravação periódica recusada com outra já na fila separa o saldo do livro-razão (D8, critérios 15 e 17)

`save()` em `apps/server/src/game.ts` tira as linhas de `player.ledger` e só as devolve quando a recusa
chega. Se uma troca de dono começa nesse intervalo, `write()` grava o personagem inteiro, já com o efeito
da venda, sem as linhas dela. Elas ficam para uma gravação posterior; se o servidor cair antes, somem.

- Sondagem (`p1.ts`): vender a faca (25 → 28 vinténs). Um gatilho no banco demora 2 s e recusa a primeira
  gravação com `23514`. Durante a espera, largar um pão. Depois que o pão aparece no chão, matar o servidor.
- Resultado: o livro-razão tem só o `drop` do pão, e `audit` acusa `coin: held 28, recorded 25` e
  `deck_knife: held 0, recorded 1`. A diferença é permanente.

### 2. Com a fila atrasada mais de 60 s, quem já tem algo em trânsito não recebe `busy` (critério 18, TDD 4.4)

Em `runTick` (`packages/rules/src/world.ts`), `player.change` adia o `drop` antes de `canChange` ser
olhado. A ordem fica sem resposta. Como `Orders` só envia a próxima ordem de item depois da resposta, a
página dessa pessoa também para de vestir, mover, depositar, comprar e fechar a janela pelo X. Andar ainda
funciona, porque passa na frente da fila.

- Sondagem (`p2.ts`): travar `value_ledger`, Ana larga um pão, esperar 66 s. Ana pede outro `drop` e depois
  `equip`, pela classe `Orders` da página. Bia, sem nada em trânsito, pede um `drop`.
- Resultado: Bia recebe `busy`. Em 6 s, Ana não recebe recusa nem `ack`, e o `equip` nem chega a ser enviado.
- Pela leitura do código, pegar tem o mesmo defeito: `arrive` retorna antes de olhar `canChange`.

### 3. Gravação de saída recusada em definitivo descarta o que a pessoa fez (critério 15)

O critério manda manter o personagem e as linhas pendentes e tentar de novo. Em `depart()`, se ninguém
voltou ainda, a recusa só gera `character.not_saved_on_exit` no registro e apaga a memória, sem nova tentativa.

- Sondagem (`p3.ts`): vender a faca, sair, e o banco recusar só a primeira gravação com `23514`. Voltar 4 s depois.
- Resultado: a faca voltou e há 25 vinténs em vez de 28. `audit` não acusa nada, porque saldo e linhas se
  perderam juntos: é perda de progresso, não duplicação.

## Notes

- Critério 7, limite: uma ordem de pegar processada no próprio tick 300 ainda pega o item, porque o prazo é conferido no fim do tick (`p4.ts`: "order in tick 300 -> picked up").
- Suspeita não sondada: em `depart()`, se a pessoa voltar e sair de novo antes da recusa da primeira saída, as linhas não têm a quem voltar, e a segunda gravação pode levar o saldo sem elas (mesma família do achado 1).
- Mochila cheia: a pessoa anda até o item e só é avisada ao chegar. O critério 6 permite; a fatia do Design Doc diz que a ação "não começa".
- Comprar "tudo" pode comprar menos do que caberia: `mostToBuy` não conta o espaço que as moedas liberam quando são gastas por inteiro.
- Clicar em um item e logo em seguida no chão, dentro do mesmo tick, perde a primeira ordem sem aviso. Está previsto em AD-021.
- Compra e venda entram no banco só na próxima gravação, até 30 s depois. Uma queda desfaz os dois lados juntos, como o plano registra (critério 10, AD-019).
- `writer.ts` trata também a classe SQLSTATE `P0` como recusa definitiva; a door 2 do plano lista só 21, 22, 23 e 42.
- Não sondados por mim, só cobertos pelos testes da branch ou pela leitura: resposta perdida no `COMMIT` (14), perda da trava (16), sorteio no mesmo tick (8) e banco com 200 espaços (22).
