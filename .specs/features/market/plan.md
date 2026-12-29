# Market

**Approved**: 2026-12-26 - user: "implemente o MVP" - dito ao Design Doc do MVP, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo. A construção antes do alfa foi liberada pelo dono em 2026-12-29 (`AGENTS.md`, fila, item 3)
**Settled mid-build:** none
**Review:** sent at 7c1a017
**Fix pass:** done - os três achados: os campos têm o teto de 1.000.000.000; os dois botões de cada oferta ficam sempre na tela, para o teclado não cair no de cancelar; voltar ao balcão pede os preços de novo. Das notas: perder a corrida de cancelar deixa de contar como falha de gravação, e a janela cabe em tela estreita
**Break the plan:** round 1 - critical: 0, high: 1 - a mochila é gravada inteira, decidida antes da transação: coletar tira da oferta exatamente o que foi reservado ou recusa tudo, e toda recusa ou recuperação relê as ofertas afetadas; critérios 8, 9 e 13

## Problem

Quem quer vender ou comprar precisa achar a outra pessoa no mundo, na mesma hora, e trocar frente a frente. Evidência:
Design Doc, fatia Market.

Quando isto for entregue, há um balcão de mercado na cidade: deixa-se uma oferta de compra ou venda, ela se cruza
sozinha, mesmo com o dono fora, e o que resulta espera numa caixa de coleta. Sobe desligado (interruptor `market`).

## Must never

Do TDD (4.3, 4.4) e das decisões D2, D3 e D8.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| item ou ouro criado, sumido ou com dois donos | toda mudança é uma transação da fila única de gravação, com linha no livro-razão; a auditoria conta a oferta como dono | 7, 13, 17 |
| queda no meio da gravação deixar um lado só | idem, e `recover` confere o que ficou | 8 |
| executar ou coletar duas vezes o mesmo resto | a transação trava a oferta e tira exatamente o que foi reservado na mochila; se não houver tudo, recusa e nada é gravado, nem o personagem; depois de recusa ou queda, as ofertas são relidas | 8, 9, 14 |
| alguém ofertar, sem querer, contra si mesmo | ofertas do mesmo personagem não se cruzam | 10 |
| o mercado desligado prender o que é de alguém | cancelar e coletar não olham o interruptor | 16 |

## External behavior

None - nenhum terceiro é tocado

## Shape

Reusa a mudança de dono que já existe (`Change`, fila do `Writer`, livro-razão). As regras que mudam resultado rodam em
`packages/rules`, sem banco.

1. in: `protocol` (exists) - intenções `create_offer`, `cancel_offer`, `collect`, `browse`
2. `rules/market` (new) - valida, segura e recebe os itens, casa ofertas e calcula a taxa
3. `db/market` (new) - na transação da fila: grava a oferta, trava as contrapartes, aplica o que as regras calculam, escreve execuções e livro-razão
4. `server/game` (exists) - manda a operação junto da mudança e devolve a cada um as suas ofertas
5. out: `client/market-window` (new) - ofertas, criação e caixa de coleta; estação `market` no mapa

```mermaid
flowchart LR
    A[1. protocol] --> B[2. rules/market] --> C[3. db/market] --> D[4. server/game] --> E[5. client/market-window]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | migração 011: `market_offer`, `market_trade`, linha `market` em `switch` (desligada) |
| readers | auditoria passa a contar ofertas; exclusão de conta cancela as ofertas abertas |
| shared code | `WriteRequest` ganha uma operação de mercado; `Owner` ganha `offer`; protocolo 12 → 13 |

```mermaid
erDiagram
    character ||--o{ market_offer : publica
    market_offer ||--o{ market_trade : compra
    market_offer ||--o{ market_trade : vende
    market_offer ||--o{ value_ledger : segura
```

New: `market_offer`, `market_trade`; `value_ledger` ganha o dono `offer`. Data: `market_offer(id uuid, character_id, side, item, price, quantity, remaining, items, coins, gross, tax, created_at)`.
`remaining` é o que falta executar; `items` e `coins` são a caixa de coleta. Uma oferta de compra segura
`remaining * price` em ouro; uma de venda, `remaining` itens. `market_trade(id, buy_id, sell_id, quantity, price, tax, at)`.

States: uma oferta está **viva** enquanto `remaining > 0 or items > 0 or coins > 0`; depois disso não aparece mais.

## Surface

| Route | In | Out | Status | Who |
| --- | --- | --- | --- | --- |
| `WS /ws` | `create_offer {side, item, quantity, price}`, `cancel_offer {offer}`, `collect {offer}`, `browse {item}` | `you.market {open, offers}` com a janela do balcão aberta; `book {item, buys, sells}`, 5 melhores preços por lado, sem nomes; recusas `not_there`, `switched_off`, `no_materials`, `not_enough_coins`, `not_sold`, `too_much`, `offers_full`, `inventory_full`, `busy`, `not_saved` | `101`, `401`, `403`, `429` | dono da sessão, no balcão |

`offers`: `{id, side, item, price, quantity, remaining, items, coins}`.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| estrutura do banco | migração 011 só acrescenta: `market_offer`, `market_trade(id, buy_id, sell_id, quantity, price, tax, at)`, linha `market` em `switch` com `off = true` | oferta em memória gravada de tempos em tempos - uma queda duplicaria item |
| dono no livro-razão | `from_kind`/`to_kind` ganha `offer`, com o id da oferta; motivos `offer`, `match`, `tax`, `collect` | a oferta como se o item ainda fosse do personagem - a auditoria não veria o que o mercado segura |

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-18, criar, cancelar e coletar (P1)

**Acceptance Criteria**

1. WHEN alguém no balcão cria uma oferta de venda THEN os itens SHALL sair da mochila e ficar retidos; de compra, `quantity * price` em ouro
2. IF já há 4 ofertas vivas THEN a quinta SHALL ser recusada com `offers_full` e nada SHALL sair da mochila
3. The offers SHALL aparecer só a quem as fez, com o quanto falta e o que há para coletar, e sobreviver a sair e voltar e a reinício do servidor
4. WHEN o dono cancela THEN só o que resta SHALL ir para a caixa de coleta (itens na venda, ouro na compra)
5. WHEN o dono coleta THEN SHALL receber o que couber, e o resto SHALL continuar na caixa
6. IF a gravação é recusada THEN nada SHALL mudar de dono e quem pediu SHALL ser avisado
7. The audit SHALL contar o que cada oferta segura e fechar com o livro-razão depois de qualquer sequência
8. IF a conexão com o banco cai no meio da gravação THEN criar, cancelar e coletar SHALL acontecer uma vez ou nenhuma
9. IF dois pedidos de coletar ou cancelar chegam juntos THEN nada SHALL ser entregue duas vezes

### S2: OPE-19, as ofertas se cruzam (P1)

**Acceptance Criteria**

10. WHEN há contraparte de outro personagem THEN SHALL executar na hora, total ou parcial: melhor preço primeiro, depois a mais antiga, ao preço da que já estava
11. WHEN o comprador ofereceu mais que o preço executado THEN a diferença SHALL ir para a caixa de coleta dele
12. The tax SHALL ser 2% do ouro bruto acumulado da oferta de venda, para baixo, e o líquido SHALL ir para a caixa do vendedor; a taxa SHALL sair do jogo com linha no livro-razão
13. WHEN executa com o dono da outra ponta fora THEN a caixa dele SHALL estar certa quando voltar; dentro, SHALL atualizar na hora
14. IF um cancela enquanto outro executa THEN só o que ainda resta SHALL ser devolvido
15. WHEN alguém consulta um item no balcão THEN SHALL ver os melhores preços e quantidades dos dois lados, sem nomes

### S3: desligado e excluído (P1)

**Acceptance Criteria**

16. IF o interruptor `market` está desligado THEN criar e consultar SHALL ser recusados, a janela SHALL dizer que o mercado ainda não abriu, e cancelar e coletar SHALL funcionar
17. WHEN uma conta é excluída THEN as ofertas abertas dela SHALL ser canceladas, sem deixar de fechar a auditoria

## Out of scope

| Excluded | Why |
| --- | --- |
| histórico de preços, gráfico, avisos de venda | não estão na fatia |
| validade de oferta | default do Design Doc: não expiram |
| abrir o mercado aos jogadores | cabe ao dono |

## Assumptions

Os três primeiros são defaults escritos no Design Doc aprovado; os demais são do agente, sem pergunta, por decisão da fábrica (`AGENTS.md`).

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| taxa | sobre o total acumulado da oferta de venda, para baixo | default aprovado no Design Doc | n |
| validade | não expiram | default aprovado no Design Doc | n |
| mesmo dono | não se cruzam | default aprovado no Design Doc | n |
| vaga de oferta | ocupada até não restar nada a executar nem a coletar | sem isso a lista cresce sem fim | n |
| o que se vende | só o que está na mochila | equipado e banco exigem um passo antes | n |
| teto | 1.000.000.000 de ouro por oferta | números exatos no servidor e no banco | n |
| balcão fechado | a banca fica na praça e a janela diz que não abriu | mais simples que esconder, e reversível | n |

**Open questions:** none - o que faltava o agente decidiu, pela opção mais fácil de reverter.

## Answers

none - no question was asked

## Differences from the source

None - a construção antes do alfa foi decisão do dono; o resto segue a fatia

## Sources

- Linear OPE-18, OPE-19 - binding - título e linha
- Linear, Design Doc 18c80772 - binding - fatia Market, D2, D3, D8
- Linear, TDD f43294c2 - binding - 4.4, 8 e 10
