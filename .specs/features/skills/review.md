verified_sha: 41efd71b9cb7d1d8fc8e8a2a5692f31081ff1741
fix_pass_sha: e70dbe5e5e2145424803f3f35efc93dbc97d4dbd

# Revisão: Skills (OPE-9, OPE-10)

## Verdict

**Corrigir um ponto pequeno e integrar.** O que foi construído faz o que o pedido, o Design Doc e o plano
pedem, exceto metade do critério 18: a página não diz que a loja não paga por comida queimada. Não encontrei
item, moeda ou experiência perdidos, duplicados ou mal registrados. O plano não tem respostas citadas em
`## Answers`.

Conferido:

- **No navegador, com o servidor real:** painel das 8 skills; loja; bigorna (receitas, o que falta, nível
  exigido, lote, parar ao andar); recusa de vestir ferro; dois no mesmo veio, com um só minério, o veio
  vazio para os dois e para quem recarregou a página, e os dois continuando sozinhos; pesca sem linha;
  fornada de 12 com 3 queimadas, aviso e nenhuma experiência pelas queimadas.
- **Por leitura:** cada linha de `Must never`, nos caminhos de ordem repetida, troca de alvo, troca de dono em
  andamento, saída, volta antes da gravação, gravação recusada e tomada por outra aba.
- **Ritmo:** a simulação do repositório com 8 sementes deu de 11,08 a 11,21 h para o conjunto de aço de maré.
- **Testes:** `npm run check` passou (341) e `npm run e2e` passou (20).

As sondagens usaram bancos descartáveis de `tools/game-server.ts`. Scripts e capturas em
`/tmp/claude-0/s/259234751017/scratchpad/review-skills/`.

## Findings

### 1. A página não diz que a loja não paga por comida queimada (critério 18)

Em `apps/client/src/panels.ts`, `choicesFor` só oferece vender quando `sellPrice(item) > 0`. Com peixe
queimado a página nunca envia `sell`, então a recusa `worthless`, que tem texto pronto, nunca aparece. A pessoa
lê "clique em um item da mochila para vender", clica e recebe só um menu com "Largar". O servidor está certo:
recusa a venda com `worthless`.

- Sondagem (`ui.ts`, `shop-burnt.png`): com a loja aberta e dois `burnt_fish` na mochila, clique esquerdo e
  depois direito no peixe.
- Resultado: nos dois casos o menu é "Peixe queimado / Largar", o aviso fica vazio, o título é só "Peixe
  queimado" e nenhum texto da página fala do valor.

## Notes

- Três cliques rápidos em "Barra de cobre" com quantidade 1 e material para 3 fizeram 1 barra: cada ordem `produce` substitui a anterior. O plano não pede que somem, mas na loja e no banco cada clique conta.
- `firstTry` em `packages/rules/src/work.ts` diz que pedir de novo não adia, mas uma ordem `produce`, ou a troca de veio, que chega no tick exato da vez (`readyAt <= now`) ganha mais 4 ticks de espera. Só atrasa quem pede, nunca acelera; não sondado.
- Clicar de novo na bigorna ou no forno durante um lote encerra o lote, porque `use` chama `halt`; quem fechou a janela não consegue reabri-la sem parar. Lido no código, não sondado.
- Quanto falta para o próximo nível só aparece em número ao passar o mouse; à vista há apenas a barra (critério 1).
- Subir de nível no mesmo tick em que a mochila enche deve trocar o aviso de mochila cheia pelo do nível, pois há um só espaço de aviso; não sondado.
- `audit` confere itens, não experiência; quem prova que ela volta junto com os itens (critério 13) é o teste de queda, não a ferramenta do operador.
- Quem colhe alga aparece com vara de pescar na mão, embora o recurso não peça ferramenta (`toolFor` olha só a skill).
- O "+18 Mineração" sobe por cima do nome de um veio próximo e fica difícil de ler (`vein-spent.png`).
- A simulação de ritmo começa com picareta e martelo na mochila e sem ninguém disputando os veios; o tempo real de um novato será um pouco maior.
