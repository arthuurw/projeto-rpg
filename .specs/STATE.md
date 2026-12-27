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
| AD-013 | Toda escrita de posição e de sessão de jogo sai, em ordem, pela conexão que detém a trava do banco; o tick só entrega à fila | um processo que perdeu a trava não consegue gravar; D3 | active | 2026-12-27 |
| AD-014 | Os testes e a carga criam bancos próprios em `TEST_DATABASE_URL` e logam pelas rotas reais contra um provedor falso em `tools/`, que o servidor só aceita na própria máquina | nenhum atalho de login no código do servidor | active | 2026-12-27 |
| AD-015 | A entrada fica fechada por padrão (`INVITES` vazio) | abrir o jogo a pessoas cabe ao dono | active | 2026-12-27 |
