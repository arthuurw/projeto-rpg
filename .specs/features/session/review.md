verified_sha: 2512c0bfef4b01be9abca31fa4effd406f5ab566
fix_pass_sha: 62a68347252f82422cbaff424ecfbd1e34afc599

# Review: Session

**Veredito: não passa ainda.** O fluxo principal funciona (login, criação, praça, sair, voltar, segunda aba, pt e en), mas há um caso em que a posição e o jogo feito se perdem (achado 1) e um em que o operador apaga a conta errada sem volta (achado 2).

Não há capturas; não há tabelas de tela.

## Findings

Sondas em `scratchpad/review/probe.mjs` e `ui.mjs` (fora do repositório), contra o servidor real, banco descartável e provedor falso. A lentidão do banco foi injetada por um proxy TCP que segura por 1,5 s a resposta da leitura do personagem.

1. **Leitura lenta devolve o personagem a um estado velho e perde o que se joga depois** (critérios 17 e 18, "volta no mesmo lugar"). `apps/server/src/server.ts`, `enter()`: `saves.pending()` só é consultado depois do primeiro `SELECT`. Se a gravação da saída termina entre a execução do `SELECT` e a chegada da resposta, `pending` já está vazio e a linha lida é antiga, com versão antiga. O comentário "Read before the database" não corresponde ao código.
   - Entrada: aba A anda até (52,49); aba B pede entrada (leitura segurada); A fecha.
   - Retorno: o banco ficou com (52,49) v1, mas B entrou em (43,48). B andou até (43,50) e saiu: o banco continuou (52,49) v1, porque a gravação foi recusada por versão. Ao voltar, o personagem apareceu em (52,49).
2. **`delete-account` com nome sem aspas apaga outra conta** (critério 26). `apps/server/src/operator.ts` ignora argumentos a mais, e nomes aceitam espaços.
   - Entrada: personagens `Ana` e `Ana Maria`; `operator.ts delete-account Ana Maria`.
   - Retorno: saída 0, "account deleted"; `Ana` virou `Jogador#3` e `Ana Maria` continuou. É irreversível.
3. **Aba que só está reconectando toma o personagem da aba nova** (critério 23, "entrar em outra aba assume"). Se o `hello` com `resume: true` chega enquanto a aba nova ainda carrega, ele vira o pedido mais recente e, sem ninguém no mundo, passa.
   - Entrada: aba nova envia `hello` (leitura segurada); 300 ms depois a antiga envia `hello` com `resume: true`.
   - Retorno: a nova recebeu `closing:session_taken`; a antiga recebeu `welcome`.
4. **Banco fora ao abrir a página culpa o navegador.** `/me` responde 503, `enterGame` lança, e `main.ts` mostra `status.failed`.
   - Entrada: `/me` substituído no navegador por 503 `unavailable`.
   - Retorno: "The game could not be loaded. Check that your browser allows 3D graphics and reload."
5. **`POST /auth/logout` fora do limite por endereço** (critério 14 diz `/auth/*`; a tabela Surface não lista 429 para o logout, então o plano se contradiz). Menor.
   - Entrada: 60 `POST /auth/logout` com limite 30 por minuto. Retorno: 60 respostas `204`.

## Notes

- Quem entra com o provedor errado cai na tela de nome sem botão de sair (`#logout` oculto, visto no navegador); o cookie `HttpOnly` dura 30 dias, então trocar de provedor exige limpar os cookies.
- Os nomes (`#names`) são pintados por cima do aviso central: na aba que perdeu o personagem, o nome cobre a caixa "aberto em outro lugar" (visto a 1280x720).
- O pedido diz que a aba antiga informa que a sessão terminou; o texto é "Este personagem foi aberto em outro lugar", como no critério 23.
- Queda silenciosa de rede só tira o personagem após 15 a 30 s (batimento de 15 s), não "no mesmo instante"; lido no código, sem sonda.
- O aviso de provedor fora do ar só aparece se o provedor redirecionar de volta; se a página dele não abre, a pessoa vê apenas o erro do provedor (o aviso de contas separadas já está na tela de login).
- `auth.provider_failed` registra a mensagem do erro, e um erro de `JSON.parse` inclui um trecho do corpo do provedor; com resposta fora do padrão, um token poderia aparecer no registro (critério 13); sem sonda.
- Atrás de um proxy que não preserva `Host`, `GET /auth/{provider}` redirecionaria para si mesmo em laço; vale dizer no README; sem sonda.
- `scripts/dev.ts` exige um PostgreSQL local ou `DATABASE_URL`; sem efeito em produção.
