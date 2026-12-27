# Projeto RPG

RPG multiplayer 3D low-poly no navegador, no gênero do Old School RuneScape, com nome, mundo, textos e arte próprios. O jogador coleta, produz, luta e negocia num mundo único e persistente. O jogo é o produto; este repositório é operado por uma **fábrica agêntica**: agentes descobrem, projetam, constroem e revisam, e o dono (arthuurw) aprova uma vez por ciclo.

"Projeto RPG" é codinome. O nome do time no Linear lembra a marca da Jagex: use só o codinome em código, commits, telas e textos.

## Fonte da verdade

O Linear guarda o que foi decidido; o repositório guarda o código. Leia pelo MCP do Linear antes de planejar ou construir:

- **Projeto** `P-OPE-1` (Projeto RPG — MVP): estado do trabalho, uma issue por fatia.
- **Design Doc** `18c80772-b1e0-46b4-89c8-cc91de9fa571`: regras do jogo, decisões D1 a D8, fatias e ordem.
- **TDD** `f43294c2-74e2-47ab-a642-e9f5649b6b2d`: arquitetura, contratos, segurança, testes e operação.

Em regra de jogo, o Design Doc prevalece sobre o TDD.

## O ciclo

Todo desenvolvimento novo percorre os cinco passos, nesta ordem.

1. **Descobrir** com `/tlc-discover`. Responda você mesmo às perguntas da entrevista, com evidência ou com a sua recomendação. O veredito não para aqui: ele é julgado no passo 3. Pronto quando toda pergunta tem resposta ou virou premissa escrita.
2. **Projetar** com `/technical-design-doc-creator`. Abra o TDD com "Premissas para aprovação": tudo o que você decidiu no lugar do dono, uma linha cada, com a recomendação. Rascunhos ficam em `.design/`. Pronto quando nada que bloqueie a construção está sem proposta.
3. **Aprovar.** Apresente o resumo e as premissas, e pare. É a **única interação** do dono no ciclo. Só uma resposta explícita dele aprova.
4. **Gravar no Linear.** Publique os documentos aprovados no projeto e crie uma issue por fatia, na ordem definida.
5. **Construir** com `/tlc-spec-lean`, uma fatia por vez, até a última, sem novas perguntas.

Já coberto por documento aprovado (uma fatia pendente, ou um defeito que contraria o comportamento aprovado): entre direto no passo 5.

### A aprovação vale para a construção

A aprovação do TDD é também a aprovação do plano que `/tlc-spec-lean` pede. Em `plan.md`, copie as palavras do dono na linha `**Approved**` e cite o TDD. As decisões que o plano perguntaria já estão nos documentos; as que faltarem você toma, pela opção mais fácil de reverter, e registra em `.specs/STATE.md`.

Ela autoriza também, para o trabalho aprovado: branch por fatia, push, pull request e merge em `main` com testes verdes e a revisão do subagente encerrada.

### Quando voltar ao dono

Abra um novo ciclo, com proposta pronta, quando o trabalho exigir mudar uma decisão D1 a D8, ampliar o escopo ou contrariar algo aprovado. Siga com as fatias que não dependem disso.

São sempre atos do dono: contratar ou pagar, publicar em produção, tornar o repositório público e abrir o jogo a pessoas.

## Ao iniciar uma sessão

Descubra o próximo trabalho no Linear e comece, sem esperar instrução:

1. Issue em andamento: retome pelo `plan.md` da fatia em `.specs/`.
2. Fatia aprovada pendente: construa a primeira cujas dependências terminaram.
3. Documento à espera de aprovação: apresente-o e pare.
4. Nada pendente: inicie um ciclo para o próximo item do backlog.

## Linear em dia

O Linear muda junto com o trabalho, no mesmo passo:

- fatia começou: issue em andamento, com link do branch;
- fatia integrada: issue concluída, com link do pull request e o que ficou diferente do previsto;
- a construção mostrou que um documento está errado ou incompleto: corrija o documento, sem alterar o que foi aprovado;
- premissa ou pendência resolvida: atualize "Em aberto".

## Guardas do projeto

- **Conteúdo original.** Você conhece o RuneScape de memória e tende a reproduzi-lo. Crie nomes, textos, mapas e números próprios, e confira a semelhança antes de integrar. Arte de terceiros entra só se for CC0, com fonte e licença anotadas.
- **Item nunca tem dois donos.** Toda mudança de dono de item ou ouro segue D2, D3 e D8 e traz um teste de queda no meio da gravação.
- **Privacidade.** Dados pessoais, segredos e texto de chat ficam fora de commits, registros e issues.

Documentos, issues e textos de pull request em português; código e identificadores em inglês.
