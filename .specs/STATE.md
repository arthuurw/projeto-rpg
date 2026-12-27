# Project state

## Decisions

Tomadas pelo agente durante a construção, salvo quando a linha disser o contrário.

| ID | Decision | Rationale | Status | Date |
| --- | --- | --- | --- | --- |
| AD-001 | Um pull request por funcionalidade (prefixo da issue), fechando todas as issues dela | a revisão roda uma vez por funcionalidade; assim nada entra em `main` com revisão aberta | active | 2026-12-27 |
| AD-002 | npm workspaces: `packages/*` para código compartilhado, `apps/server`, `apps/client` | vem com o Node; nenhuma ferramenta a mais para o contribuidor | active | 2026-12-27 |
| AD-003 | O servidor roda TypeScript direto no Node (`node src/main.ts`), só com sintaxe apagável e imports com `.ts` | sem etapa de build no servidor; o `tsc` só confere tipos | active | 2026-12-27 |
| AD-004 | Toda mensagem do WebSocket é um esquema Zod em `packages/protocol`; tipos derivam do esquema | formato, validação e tipo têm uma fonte só | active | 2026-12-27 |
| AD-005 | Tick atrasado não é recuperado em rajada: executa um e realinha o relógio, contando os perdidos | rajada faria o mundo acelerar após uma pausa; o jogo conta tempo em ticks | active | 2026-12-27 |
| AD-006 | Textos do cliente são chaves em `pt` e `en`; o servidor envia só códigos | TDD 4.5; D5 | active | 2026-12-27 |
| AD-007 | O `plan.md` diz na linha `Approved` que a autorização vem do TDD pelo `AGENTS.md`, e deixa com `n` o que o dono não respondeu | não atribuir ao dono palavras sobre um plano que ele não viu; o validador da skill reclama dessas linhas, e isso é aceito | active | 2026-12-27 |
| AD-008 | Regras em `packages/rules`: recebem estado, ações e sorteio; nunca leem relógio, rede ou `Math.random` | TDD 4.2; permite reproduzir qualquer defeito | active | 2026-12-27 |
| AD-009 | Conteúdo é JSON em `packages/content/data`, validado ao carregar; `CONTENT_VERSION` resume tudo e o servidor recusa página com resumo diferente. Todo arquivo novo de dados entra nesse resumo | página aberta durante uma mudança mostraria um mundo que não existe | active | 2026-12-27 |
| AD-010 | `game.ts` é dono de quem está no mundo e do que cada um vê; `connection.ts` só cuida do transporte. Assumir a conexão troca o dono antes de derrubar a antiga | na ordem inversa, a conexão antiga levava o personagem junto | active | 2026-12-27 |
| AD-011 | Orçamento da cena: até 400 chamadas de desenho e 1 milhão de triângulos com 100 personagens à vista | sem placa de vídeo aqui, é o que dá para conferir a cada mudança; os 30 quadros por segundo em notebook simples seguem pendentes com o dono | active | 2026-12-27 |
| AD-012 | Arte entra em `apps/client/src/assets` (nome com resumo, cache permanente) e em `CREDITS.md` | carga rápida e licença conferida por teste | active | 2026-12-27 |
| AD-013 | Toda escrita de posição e de sessão de jogo sai, em ordem, pela conexão que detém a trava do banco; o tick só entrega à fila | um processo que perdeu a trava não consegue gravar; D3 | superseded by AD-016 | 2026-12-27 |
| AD-014 | Os testes e a carga criam bancos próprios em `TEST_DATABASE_URL` e logam pelas rotas reais contra um provedor falso em `tools/`, que o servidor só aceita na própria máquina | nenhum atalho de login no código do servidor | active | 2026-12-27 |
| AD-015 | A entrada fica fechada por padrão (`INVITES` vazio) | abrir o jogo a pessoas cabe ao dono | active | 2026-12-27 |
| AD-016 | Tudo que é do personagem é lido e gravado por `Writer` (`apps/server/src/db/writer.ts`): fila única, uma transação por trabalho, na conexão que detém a trava. Falha passageira é repetida antes da próxima; recusa definitiva volta a quem pediu; época diferente ao reconectar encerra o processo | D2 e D3; a fila anterior repetia para sempre o que o banco recusava e não sabia se uma gravação sem resposta tinha valido | active | 2026-12-27 |
| AD-017 | Gravação de personagem leva a versão de n a n+1, inclusive a periódica. Após resposta perdida, n+1 quer dizer que valeu | é o que reconhece gravações sem linha no livro-razão | active | 2026-12-27 |
| AD-018 | Troca de dono nas regras é um `Change`: o espaço de quem sai e o de quem chega ficam travados em `Container` até `settleChange`; um por personagem de cada vez. Quem ganha uma nova forma de trocar de dono usa isso, nunca move a pilha direto | garante lugar para os dois desfechos | active | 2026-12-27 |
| AD-019 | O que envolve uma pessoa só e o jogo (loja, criação) vale na hora e vai na próxima gravação, com as linhas em `player.ledger` | uma queda desfaz os dois lados juntos | active | 2026-12-27 |
| AD-023 | Linha do livro-razão fica com o personagem até a gravação ser confirmada. Cada gravação leva todas as não confirmadas, e `WrittenState.recorded` impede repetir as que outra já pôs no banco | saldo gravado sem a sua linha é diferença permanente se o servidor cair em seguida (revisão de OPE-7) | active | 2026-12-27 |
| AD-025 | O cliente reduz a resolução sozinho (até 40%) quando passa 4 s abaixo de 24 quadros por segundo, e não volta a subir até recarregar (`render/sharpness.ts`) | a máquina do CI desenhava a 2 qps e estourava o prazo dos testes; o mesmo vale para notebook fraco. Preencher pixels é o gargalo: 9,7 → 22 qps com metade da resolução | active | 2026-12-27 |
| AD-024 | Painel do cliente se redesenha com `update` (`apps/client/src/panels.ts`), que mantém os elementos iguais; nunca com `replaceChildren` sobre algo clicável | trocar o botão entre apertar e soltar perde o clique, e novidade chega a qualquer momento | active | 2026-12-27 |
| AD-020 | Todo teste que mexe em item termina conferindo `audit()`; toda regra nova de item entra no sorteio de `conservation.test.ts` | TDD 8: propriedade em toda mudança de dono | active | 2026-12-27 |
| AD-021 | No cliente, ordem sobre item entra na fila de `Orders` e sai quando a anterior é aceita; ordem de ir a algum lugar limpa a fila | o servidor aceita uma ordem por tick e esquece as do meio | active | 2026-12-27 |
| AD-026 | Atividade contínua (coletar, produzir) é `player.activity`; o tick da próxima tentativa é `player.readyAt`, do personagem. Nova atividade usa `begin`/`firstTry` de `packages/rules/src/work.ts` | senão repetir ou trocar a ordem aceleraria a coleta | active | 2026-12-27 |
| AD-027 | Item que a versão não conhece fica em `place = 'shelved'`, e volta ao banco quando ela o conhecer | voltar de versão não pode trancar quem tem item novo | active | 2026-12-27 |
| AD-028 | Ritmo de progresso se mede com `packages/rules/test/progress.ts`, que joga pelas regras e pelo mapa reais; curva `60 * (n - 1)^2.2`, conjunto de aço de maré em cerca de 11 h. Mudou número de coleta, receita ou mapa, o teste diz se saiu da faixa | Design Doc pede validação por simulação | active | 2026-12-27 |
| AD-022 | Zod só é importado do pacote que já o configurou (`packages/content/src/zod.ts`, `packages/protocol`) | a sondagem proibida pela política da página acontece ao criar o primeiro esquema | active | 2026-12-27 |
