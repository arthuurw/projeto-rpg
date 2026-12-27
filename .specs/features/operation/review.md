verified_sha: ad76f307734286f9089690212397ee8e167a9a07
fix_pass_sha: 45b46761cd7e87318ee8fefa8df3b40f78b04a10

# Revisão: Operation (OPE-16, OPE-17)

**Veredito: não está pronto para integrar.** O caminho principal funciona: empacotar, ensaiar com bots, publicar,
reverter, copiar, restaurar, avisos e painel. Mas restaurar altera textos sem avisar, pode apagar a própria cópia que
ia restaurar e perde banimentos, e o aviso de manutenção fica preso na tela depois de uma publicação. Os achados 1 a 3
tocam o que o plano diz que nunca pode acontecer; os 4 a 6 contrariam critérios. Nada publica em produção, contrata ou
abre algo a pessoas: a restrição do dono foi respeitada.

Como foi conferido: leitura de todo o diff desde `a49e6f1`, do TDD (7, 9, 10) e do Design Doc; `ops/test` em uma cópia
do repositório (19 de 20 passam; o que falha só falha porque a cópia não tem `.git`); jogo aberto no navegador com aviso
de manutenção, entrada fechada e painel. Os estados foram criados por SQL em bancos descartáveis dos testes; nenhuma
resposta foi simulada. As sondas estão em `/tmp/claude-0/s/259234751017/scratchpad/review-operation/`.

## Findings

1. **Crítico - restaurar corrompe letras acentuadas, sem erro nenhum** (`ops/lib.ts`, `finish`; `ops/database.ts`,
   `load`). `output += chunk` converte cada pedaço da saída do `pg_restore` em texto separadamente; a letra acentuada que
   cai na divisa entre dois pedaços vira `��`, e é isso que o `psql` grava. O livro-razão confere e o comando diz que deu
   certo. A mesma função serve a restauração, o ensaio e a volta automática depois de migração falha, e vale para
   qualquer texto do banco, inclusive nome de personagem.
   Sonda: 60.000 falas `ação não é maçã N`, `backUp`, `restore --replace`. Voltaram 59.991 intactas e 9 estragadas, como
   `aç��o não é maçã 17745`. Com 4.000 falas nenhuma se estragou: depende do tamanho do banco, por isso o teste não vê.
2. **Alto - restaurar uma cópia com mais de 14 dias apaga essa cópia e falha** (`ops/restore.ts`, `backup.ts`). A cópia
   `before-restore` chama `forgetOld`, que apaga tudo que passou de 14 dias na pasta, inclusive o arquivo pedido, antes
   de ele ser lido. Atinge quem ficou sem cópias novas, justamente quando a antiga é a última boa.
   Sonda: `x.dump` com data de 15 dias atrás, `restore(x.dump, --replace)`. Resultado: `pg_restore: could not open input
   file ... No such file or directory`; o banco ficou como estava, e na pasta só sobrou `before-restore.dump`.
3. **Alto - banimento de conta criada depois da cópia some, e ninguém é avisado** (`ops/database.ts`, `afterRestoring`).
   A punição só é refeita se a conta existir na cópia. Se não existir, a conta e o banimento somem, e a pessoa pode criar
   conta de novo quando a entrada abrir. Contraria "voltar no tempo desfazer exclusão de conta ou banimento".
   Sonda: cópia, depois conta `Vilao` banida, depois `restore --replace`. Resultado: `sanction` vazia, só a conta 1 no
   banco, e nenhuma linha da saída fala disso. O mínimo é listar provedor e id de quem precisa ser banido de novo.
4. **Médio - depois da publicação, o aviso de manutenção fica na tela para sempre** (`apps/client/src/world-state.ts`,
   `apps/server/src/server.ts`). O servidor novo só manda `maintenance` quando há parada marcada, e o cliente não limpa
   `maintenanceAt` no `welcome`. Quem estava jogando reconecta sozinho com o aviso ainda aberto. Só não acontece se a
   versão nova mudar o protocolo ou o conteúdo, o que obriga a recarregar.
   Sonda no navegador: parada marcada, servidor parado, aviso cancelado e servidor de volta, como faz `deploy.ts`. Mais
   de 40 s depois: "Conectado" e "O jogo vai parar para manutenção... Faltam 0:00".
5. **Médio - primeira publicação interrompida não manda recuperar, e trava a instalação** (`ops/deploy.ts`, `deploy`). A
   marca da primeira publicação é um arquivo vazio, e a conferência trata vazio como "não há marca" (critério 3).
   Sonda: marca vazia e `current` na versão que não chegou a subir. Publicar a mesma versão: `already in operation`, com o
   jogo fora do ar. Publicar outra: `relation "maintenance" does not exist`, e a marca é apagada. Depois disso,
   `--recover` responde `no deploy was cut short`; só apagando `current` à mão.
6. **Médio - excluir a conta na primeira semana muda o retorno** (`apps/server/src/db/accounts.ts`, `deleteAccount`;
   `db/operation.ts`, `gameNumbers`). Quem sai entra na hora no "De" das duas medidas, antes de completar 7 dias, e conta
   como quem não voltou. É o número que decide o alfa, e o critério 17 diz que excluir não muda o retorno.
   Sonda: duas contas de 2 dias; antes 0 de 0 nas duas medidas. Uma é excluída: 0 de 1 nas duas.
7. **Baixo - a contagem usa o relógio do computador do jogador** (`apps/client/src/main.ts`, `showMaintenance`).
   Sonda no navegador: relógio 10 min adiantado, parada em 5 min. A tela mostrou "Faltam 0:00" desde o começo.
8. **Baixo - "Contas ativas" do dia conta a menos quando alguém sai e outro entra** (`db/operation.ts`, `addToToday`). O
   valor é o maior já visto, e as sessões de quem saiu são apagadas.
   Sonda: Ana e Bia jogam, Ana é excluída, Caio joga. Três pessoas jogaram; o painel diz 2.

## Notes

Não confirmados por sonda, ou menores.

- Critério 13: o aviso `ledger` diz só a quantidade de linhas; o critério pede linhas e itens.
- `ledger` só é conferido ao subir e a cada 24 h: depois do conserto, o aviso crítico se repete de hora em hora por até um dia.
- `checkDump` e `load` põem o banco inteiro em um texto na memória; acima de cerca de 500 MB em SQL o Node não aguenta, e param a cópia, a publicação e a restauração.
- Migração que passa de 10 s é cortada pelo limite do `Writer`, e a publicação volta atrás; na sonda a volta funcionou, mas nem o plano nem o guia falam desse teto.
- O guia instala o `rclone`, mas não manda configurá-lo (`rclone config`, como root); sem isso a cópia falha, e com ela a segunda publicação (critério 18).
- Com o armazenamento remoto fora do ar, `backUp` falha e impede também restaurar e publicar; não há como pular o envio.
- Se a versão no ar cai sozinha a cada partida, `stopped_clean` fica falso e a publicação do conserto é recusada; só resta `--rollback`, se houver anterior.
- `rehearse` apaga o banco de `REHEARSAL_DATABASE_URL` sem confirmar; no computador do dono, sem `DATABASE_URL`, nada o protege de um endereço errado.
- `--rollback` não olha a marca `.deploying` nem se a versão atual gravou todos.
- Em `replace`, se `callOff` falhar por falta de banco, `bringBack` não roda e o jogo fica parado; e a marca é apagada mesmo quando a volta falha, então `--recover` não ajuda.
- Ctrl+C é ignorado já durante os 5 min de aviso: não dá para desistir da publicação.
- `addToToday` faz duas gravações sem transação: se a segunda falhar, mortes e tempo por skill são somados de novo no minuto seguinte.
- Punições e exclusões são refeitas pelo id da conta, que se repete depois de uma restauração: restaurar em seguida uma cópia da linha do tempo antiga pode atingir outra pessoa; provedor + id seria seguro.
- `afterRestoring` não passa `GAME_TIME_ZONE` a `deleteAccount`: com outro fuso, a conta refeita cai no dia errado.
- Medida que oscila em volta do limite gera aviso e "de volta ao normal" a cada minuto; a hora de silêncio só vale enquanto dura.
- `notify.ts` marca "avisado" antes de enviar: se o Discord falhar, a queda fica 10 min sem aviso.
- O disco medido é só o de `/`; banco ou cópias em outro volume não são vistos.
- Moeda que some no chão não aparece em "Vinténs destruídos", porque o livro-razão não registra o sumiço.
- No painel, "Desligado: entrance, trades" sai em inglês; o resto está em português e sem nomes.
- `systemd-analyze verify` só reclama de `/usr/bin/node`, que não existe nesta máquina; `systemd` e Caddy foram julgados só por leitura.
