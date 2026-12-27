verified_sha: e81ce79c710e2011b7d6ced92eba37ff60233142
fix_pass_sha: d6adefe7a93fa7930b2c9eecab9ad74e3bcfbcf1

# Revisão de Combat (OPE-11, OPE-12)

**Veredito: corrigir antes de integrar.** Lutar, comer, morrer, túmulo e recuperação funcionam como pedido no
uso normal, e nenhuma sondagem mostrou item duplicado. Mas, depois de uma queda do banco, há dois caminhos em
que o túmulo vence sem que o dono pudesse abri-lo (linha de "Must never", critério 23) e os itens são
destruídos. E quem morre sem ter o que perder não é avisado.

Como foi conferido: leitura do pedido, do plano e do código; `npm run check` verde (387 testes); o jogo aberto no
Chromium em morte, dois túmulos, mochila cheia, queda de conexão em combate e dois jogadores no mesmo monstro.
`npm run e2e` não foi rodado por inteiro. As sondagens rodaram fora do repositório, em
`/tmp/claude-0/s/259234751017/scratchpad/review-combat/`.

## Findings

1. **Morte durante queda do banco: o túmulo nasce vencido e os itens são destruídos** (alto; critério 23).
   `bury` (`packages/rules/src/death.ts`) fixa `expiresAt` na hora da morte, mas o túmulo só entra em
   `world.graves` quando a gravação é confirmada, e `expireGraves` só para o prazo do que está lá. O tempo de
   espera é descontado inteiro.
   - Sondagem (P1, `createGame` com gravador controlado): personagem com vida 0 e 25 vinténs excedentes; morte
     pedida no tick 1; `keepsUp` falso do tick 101 ao 1601; gravação confirmada em seguida.
   - Retorno: no tick 1602 o dono recebe o túmulo com `expiresAt: 1602`, e no mesmo tick sai a mudança
     `grave_expired` de 25 `coin`. Quedas mais curtas encurtam o prazo na mesma medida.

2. **O tempo devolvido por queda do banco some no próximo reinício** (alto; critério 23, AD-031).
   `expireGraves` soma o tempo só na memória. `grave.expires_at` nunca é regravado (`writeGrave` usa
   `ON CONFLICT DO NOTHING`), e `seen_at` volta a ser atual quando o banco volta, então `resumeGraves` também
   não devolve esse tempo.
   - Sondagem (P2, `Keeper` e PostgreSQL reais): túmulo com 14,99 min; 1600 ticks com `keepsUp` falso;
     `expires_at` recuado 16 min para representar o relógio de parede; `markSeen` e `resumeGraves`.
   - Retorno: o jogo mostra 14,98 min ao dono; o banco tem -1,01 min; o início seguinte carrega o túmulo com
     `lastsMs: 0`, que vence no primeiro tick, com pão e 25 vinténs.

3. **Quem morre em luta sem nada a perder além das 3 unidades não é avisado** (médio; tela "aviso de morte" e
   Session, "descobre que morreu"). `bury` chama `revive` no mesmo tick, então a página nunca recebe vida 0 e
   `noticeDeath` (`apps/client/src/panels.ts`) não dispara; o texto `died.nothing` não aparece nesse caso.
   - Sondagem no servidor (P3): vida 1 e só uma faca, ao lado de um Marujo. O golpe chega com `health: 0`, e no
     mesmo tick `you.health` é `{now: 10, max: 10}`.
   - Sondagem no navegador: mesma situação. A pessoa aparece em Porto Candeia com 10/10, sem aviso e sem túmulo
     (`nada.png`).

## Notes

- Quem morre com a conexão caída volta sem aviso de morte: só vê a linha do túmulo com local e prazo (visto no navegador); sem túmulo, pela leitura, não vê nada.
- Morte sem nada a perder renasce antes de qualquer gravação; o Design Doc diz "segue fora do mundo até confirmar". Nenhum item é afetado.
- O que ficou no túmulo só aparece ao passar o mouse sobre a linha (`title`): em tela de toque não há como ver, e abrir com pouco espaço não avisa que sobrou algo.
- Logo após renascer, a barra sobre a cabeça fica vazia por alguns segundos, com 10/10 no painel (`nada.png`).
- A barra de quem está por perto só muda com golpe: comida e regeneração dos outros não aparecem até o golpe seguinte (leitura).
- Quem come e, no mesmo tick, manda ir a algum lugar pode perder a comida pedida, pois o servidor guarda só a última ordem; o item não é gasto (leitura).
- `plan.md` diz "Review: sent at 0c47300"; esta revisão foi feita em `e81ce79`, que só acrescenta esse registro.
- Conferido e certo: `in_combat` para o segundo jogador, com aviso na tela; dois túmulos com prazos próprios e marcas no mapa; abrir com um espaço livre leva espada e vinténs e deixa os pães com o mesmo prazo (P4); mochila cheia é recusada e o túmulo fica.
