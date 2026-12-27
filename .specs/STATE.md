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
