verified_sha: 1c6c9d7adbee36a0359a07922eb63cfed376165b
fix_pass_sha: 3dd3acb72fabeab116b79004122635ec28ca2f46

# Revisão: Quest

**Veredito**: quase pronto. A missão pode ser aceita, retomada e concluída, e nenhuma sonda mostrou item, vintém, experiência ou progresso perdido ou duplicado. Dois pontos do que foi pedido não são cumpridos na tela: o aviso para liberar espaço (critério 8) e a etapa desconhecida, que o diário esconde (tabela "Must never" e critério 10).

## Findings

1. **O aviso de mochila cheia não diz para liberar espaço.** O Design Doc pede "aviso para liberar espaço", e o critério 8, "a page SHALL dizer para liberar espaço".
   - Sonda (navegador, jogo real): personagem na etapa `courage` com 3/3 e os 28 espaços ocupados; clique em "Aqui está".
   - Retorno: só o aviso passageiro "Sua mochila está cheia.". A fala continua mandando ir ao charco e o diário continua "Derrote 3 Grumetes Afogados... e volte a Quitéria". O banco continua em `courage`, 3: a espera funciona, falta a orientação.
   - Onde: `refused.inventory_full` em `apps/client/src/i18n.ts` (pt e en), texto genérico reaproveitado.

2. **Etapa que a versão não conhece vira "Nenhuma missão aceita", e a conversa mostra uma chave interna.** O plano promete que "etapa desconhecida aparece como está, sem avançar".
   - Sonda (navegador): `quest_progress` com `last_lamp`, etapa `a_step_from_tomorrow`, contagem 7; abrir o diário e falar com Quitéria.
   - Retorno: diário "Nenhuma missão aceita. Procure alguém com ! sobre a cabeça.", sem marca nenhuma no mundo; conversa com o texto cru `quest.last_lamp.a_step_from_tomorrow` e o botão "Aqui está" apagado. O personagem entra e a linha não é perdida.
   - Onde: `journal()` em `apps/client/src/journal.ts` descarta a entrada; `conversation()` em `apps/client/src/panels.ts` usa a etapa sem conferir se há texto.

## Notes

- Por leitura: a recompensa pede dois espaços para quem não leva vinténs; com um só livre, o aviso diz "cheia" sem estar, e nada diz quantos espaços faltam.
- Com 3/3 derrotas, a fala ainda diz "Vá até lá" e o botão, "Aqui está", embora não haja nada a entregar.
- Texto: "Agora me escute rir" (`quest.last_lamp.meal`, pt) não faz sentido ali; o inglês diz "do not laugh", ou seja, "não ria".
- Por leitura: o diário só olha a mochila; ferramenta, lanterna ou vinténs no banco aparecem como faltando, e a dica das algas surge para quem tem dinheiro guardado.
- Por leitura: a recompensa única se sustenta em todos os caminhos lidos (troca aberta fecha a conversa, espaço travado não conta, `done` não tem saída, saída e volta levam a etapa junto).
- Verificado: telas de oferta, aceite, sem vinténs, 3/3, mochila cheia e etapa desconhecida em português, e aceite em inglês; `e2e/quest.spec.ts`; testes de quest (com as quedas do servidor), conservação, diário e protocolo; lint e tipos.
- Não verificado: `npm run check` e `npm run e2e` inteiros; a partida completa, coletando e lutando, só foi exercida pela simulação com regras e mapa reais, não no navegador.
