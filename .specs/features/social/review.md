verified_sha: f08359e953bdcf36ca0af2c075ba6f272ddfee6c
fix_pass_sha: ea72d1e4a9b9b30a1541b3dfd95555eb004da372

# Revisão de Social (OPE-13, OPE-14)

**Veredito: corrigir antes de integrar.** Conversar, trocar, denunciar, silenciar e banir funcionam como pedido no
uso normal, e a troca gravou os dois lados juntos. Mas há um caminho raro em que a troca duplica itens (primeira
linha de "Must never"), e o aviso de oferta alterada, que o Design Doc pede "em destaque", some em um tick se quem
alterou confirmar em seguida.

Como foi conferido: leitura do pedido, do plano e do código (o plano não tem respostas citadas em `## Answers`);
`npm run check` verde (487 testes); `e2e/social.spec.ts` verde (2 testes); o jogo aberto no Chromium com duas
pessoas em pedido, oferta, oferta alterada, segunda etapa e conversa. Não foram feitos: `npm run e2e` inteiro, teste
de carga e a tela de falta de espaço no navegador (só lida no código). As sondagens estão fora do repositório, em
`/tmp/claude-0/s/259234751017/scratchpad/review-social/` (`test/probe.test.ts`, `ui.ts`, `filter.ts`).

## Findings

1. **Personagem expulso no meio da troca: o outro recebe os itens e o dono continua com eles** (impacto alto,
   ocorrência rara; critérios 9 e 11, "item ficar com os dois"). `expel` (`apps/server/src/game.ts`) tira o
   personagem do mundo sem encerrar a troca aberta. Se ele já tinha confirmado a segunda etapa, o outro ainda pode
   confirmar; `write` então não acha a sessão do expulso, grava um lado só e registra as linhas dos dois.
   - Sondagem (P2, servidor e banco reais): Ana oferece 25 `coin` e confirma as duas etapas; Bia confirma a primeira.
     `UPDATE character SET version = version + 1` em Ana simula a gravação por outro processo, que é o que expulsa; a
     gravação periódica a expulsa, e Bia confirma.
   - Retorno: Bia continuou com a troca `open` e depois `done`, com 50 `coin`; Ana voltou com 25. Total no banco de
     50 para 75, e `audit` acusou `character 1, coin: held 25, recorded 0`.
   - A trava do banco existe para impedir essa expulsão; por isso é raro, não impossível.

2. **O destaque da oferta alterada some quando quem alterou confirma em seguida** (médio; critério 5 e Design Doc,
   "aviso da mudança em destaque"). `confirm` (`packages/rules/src/exchange.ts`) zera `changedBy` para os dois, seja
   quem for que confirme. É a sequência natural de quem tenta o golpe da última hora.
   - Sondagem (P1 e `ui.ts`): Ana troca 20 `coin` por 1 e confirma no tick seguinte.
   - Retorno: `changed: 'theirs'` no tick 4 e `null` no tick 5. Na página de Bia, a caixa ficou sem a classe
     `changed` e o texto virou "A outra pessoa já confirmou.". A espera de 2 s no botão e a segunda etapa continuam
     valendo.
   - O destaque também some se a própria pessoa mexe na oferta dela depois: Ana muda para 2 `coin`, Bia oferece 1
     `bread`, e Bia passa a ver `changed: 'mine'`.

3. **Na segunda etapa não há como voltar, e a mochila altera a oferta direto** (médio; critério 6, "não deixa alterar
   sem voltar", e a transição "alguém volta atrás" do plano).
   - Sondagem (`ui.ts`): os dois na segunda etapa; botões da janela e um clique no pão da mochila.
   - Retorno: só "Trocar agora" e "Cancelar"; o clique pôs o pão na oferta e devolveu os dois à primeira etapa
     (`stage: 'offer'`, revisão 7). Para retirar algo é preciso cancelar tudo ou, antes, acrescentar outra coisa.

4. **O clique em confirmar leva a revisão que chegou, não a que está na tela** (baixo; critério 6 e mecanismo da
   segunda linha de "Must never"). `confirm.onclick` (`apps/client/src/trade-window.ts`) lê `state.trade`, e a tela só
   é redesenhada no quadro seguinte. Aqui, sem placa de vídeo, a página marcou 7 quadros por segundo.
   - Sondagem (`ui.ts`): oferta nova (revisão 5, sem nada do outro lado) aplicada ao estado da página pelo acesso de
     `?debug`, e clique antes do próximo quadro, com a tela ainda em "Vintém (1)", revisão 4.
   - Retorno: a página enviou `confirm` com `revision: 5`, que o servidor aceitaria. Não perde item sozinho: oferta
     alterada sempre volta à primeira etapa, e a segunda ainda pede outra confirmação.

5. **Fala que esperou o banco é guardada com a hora errada** (médio; critérios 19 e 22). `saveMessage`
   (`apps/server/src/db/moderation.ts`) não recebe o momento da fala; vale o `now()` da gravação.
   - Sondagem (P3, `ChatLog` com banco fora por 15 s): fala às 13:47:59,700.
   - Retorno: `at` = 13:48:14,712, 15 s depois. O erro cresce com a queda, e `reports` só mostra falas até 10 min em
     volta da denúncia.

6. **O filtro deixa passar palavra com letra dobrada** (baixo; critério 15, "letra repetida"). `isBlocked`
   (`apps/server/src/speech.ts`) só desfaz repetição de três letras ou mais.
   - Sondagem (`filter.ts`): `puuta`, `PUTAA`, `merrda`, `merdaa`, `caralhoo`, `fuuck`, `shiit`, `cuu`.
   - Retorno: todas saíram intactas; `puuuta` saiu coberta.

## Notes

- Suspeita não sondada: se falta espaço para os dois, `confirm` aponta só o primeiro lado; o critério 8 pede mostrar quem precisa liberar.
- Texto só com U+3164 ou U+2800 passa por `cleanText` e apareceria como fala em branco; o critério 14 manda recusar vazio (só a função foi testada).
- Fala vazia ou longa demais é descartada sem aviso; a página já limita a 120 caracteres.
- `piranha` está na lista de palavras e é coberta também quando é o peixe, em um jogo de pesca.
- Um segundo pedido de troca substitui o primeiro em `asked`; quem clica em aceitar nesse instante pode responder a outra pessoa.
- Quem pediu a troca não é avisado quando o outro recusa ou o pedido vence; o plano não pede.
- Enter não abre a conversa enquanto o foco está em um botão, por exemplo logo após clicar em um.
- Em 1000x640, a janela da troca cobre o outro personagem e parte do balão da fala; o histórico continua legível.
- `state.chat` no cliente cresce até recarregar a página; só o que aparece na tela é limitado a 60 linhas.
- O README mostra `delete-account` sem dizer que uma sanção em vigor exige `--lift-sanctions`.
