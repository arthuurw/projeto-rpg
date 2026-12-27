verified_sha: 1369102cdafbc741a8eea79408f56340e5c2ef1a
fix_pass_sha: 17484a7d6b0577e290716c4cc297a4410444f6d7

# Revisão: Feedback (OPE-23)

**Veredito: corrigir antes de integrar.** O caminho comum faz o que o pedido e o Design Doc pedem: as quatro perguntas, o botão no jogo, a oferta na saída, `/opiniao`, uma resposta por dia e o relatório sem dono. Seis problemas foram confirmados por sonda. Os dois primeiros são os mais graves: opinião gravada na conta de outra pessoa, e envio que falha com cara de sucesso.

**Como foi conferido.** Leitura do diff inteiro contra o pedido, o Design Doc e o plano. Jogo real (`tools/game-server.ts`, banco descartável, provedor falso) aberto no Chromium: formulário no jogo, na saída e em `/opiniao`, em português e inglês, a 1280x720 e 390x844. As sondas estão em `/tmp/claude-0/s/259234751017/scratchpad/review-feedback/` (`probes.ts`, `probes2.ts`). A suíte de testes do projeto não foi executada nesta revisão.

## Findings

1. **Opinião de uma pessoa gravada na conta de outra** (Must never "um convidado apagar ou ler a opinião de outro"; critério 7). O formulário sabe de qual conta é (`mine.account`), mas o envio não diz, e o servidor usa a sessão que o navegador tiver na hora (`feedback-form.ts`, `submit`; `feedback.ts`, `answer`).
   - Sonda: conta 5 escreve "Texto da conta A" no formulário do jogo; em outra aba do mesmo navegador, sai e entra com a conta 6; a primeira aba clica em "Enviar".
   - Resultado: `feedback` = `[{ account_id: 6, liked: 'Texto da conta A' }]`. O aviso "Sua sessão terminou" aparece atrás do formulário, que continua enviando.
   - Pela leitura, sem sonda: se a conta 6 já tivesse respondido, viria `409` e a aba mostraria a resposta dela no lugar do texto da conta 5.

2. **"Enviar e sair" com o login expirado parece ter dado certo** (critério 7: "o formulário SHALL avisar"). `onSignedOut` só recarrega a página.
   - Sonda: 21 min jogados, "Sair", texto preenchido, `login_session` apagada no banco, "Enviar e sair".
   - Resultado: a tela comum de login, sem nenhum aviso, igual à de uma saída normal; `feedback` vazia. O rascunho continua na aba, mas ninguém diz isso, e ele só reaparece se a pessoa entrar no mundo e abrir "Dar opinião".
   - Em `/opiniao`, mesma sonda: aparece "Entre com a mesma conta com que você jogou…", sem dizer que o envio falhou nem que o texto foi guardado.

3. **"Sair" fica preso quando o servidor não responde** (critério 6). `shouldOffer` desiste em 2 s, mas o `POST /auth/logout` seguinte não tem prazo.
   - Sonda (resposta simulada no navegador: `/feedback` e `/auth/logout` nunca respondem): clique em "Sair".
   - Resultado: 10 s depois a tela mostra só "Saindo…", sem botão nenhum. "Agora não" usa o mesmo `logOut`.

4. **Quem jogou antes desta versão aparece como tendo jogado a atual** (critério 12). `saveFeedback` usa a versão no ar quando `play_session.version` é nula, e é nula em toda sessão anterior à migração.
   - Sonda: sessão de 5 dias atrás com `version` nula, depois `POST /feedback`.
   - Resultado: `version: 'dev'` (a versão no ar) e, no relatório, "Versão jogada: a atual". Pela leitura, o mesmo vale para quem nunca jogou.

5. **O servidor altera o que a pessoa escreveu** (`parseText`). O filtro tira tabulação e o caractere que une emojis.
   - Sonda: `liked: 'pesca\tmina 👩‍🌾 fim'`, resposta `204`.
   - Resultado: gravado `'pescamina 👩🌾 fim'`: duas palavras coladas e um emoji partido em dois.

6. **Texto que a tela prometeu guardar some em "Sair"** (Must never "texto escrito se perder"). O plano se contradiz: uma linha guarda o rascunho "até o envio dar certo", outra o apaga ao sair. O código segue a segunda sem avisar.
   - Sonda: envio com o banco falhando, aviso "O que você escreveu continua aqui.", "Fechar", "Sair" antes dos 20 min.
   - Resultado: tela de login, rascunho nulo, `feedback` vazia, nenhuma pergunta. Pela leitura, o mesmo ocorre com quem já recusou ou respondeu no dia e tem um rascunho novo.

## Notes

- `quote` não neutraliza `@` nem endereço solto: `@nome` pode notificar alguém ao publicar o relatório, e `http://…` pode virar link. Lido no código, não sondado.
- Esc na oferta de saída equivale a "Agora não": descarta sem confirmar o que já foi escrito.
- "Agora não" espera até 2 s pela gravação da recusa antes de sair; o Design Doc diz "sai na hora".
- Se `/auth/logout` falha, a página volta a `/` com a sessão válida e o personagem entra de novo no mundo; já era assim antes.
- Fechar o formulário durante um envio e reabri-lo: o término do envio antigo troca o título do novo para "Obrigado!".
- Resposta perdida depois de gravada: a nova tentativa diz "Você já tinha respondido em outro lugar", o que não é verdade; o texto não se perde.
- Desmarcar uma nota escolhida só funciona com ponteiro, não com teclado.
- Na saída, janelas fora de `showWorld` (troca, loja, túmulos) continuam visíveis atrás de "Saindo…" e do formulário.
- Em inglês, "Log out" e "Give feedback" ficam encostados, sem espaço (264 px e 264 px).
- `/opiniao/` e `/opinião` respondem 404, embora o endereço tenha sido escolhido para ser ditado.
- O aviso de anonimato diz que quem lê vê "só o tempo aproximado de jogo"; o relatório mostra também se a versão jogada é a atual.
- Relatório com uma pessoa: "1 respostas de 1 pessoas".
