verified_sha: f7d11bcfe6ffdfd0f833e9ab5d29af08430f9c36

# Revisão: Outfit (OPE-28)

**Veredito: entrega a parte gratuita do pedido, sem correção devida.** Gorro, capuz e colete aparecem no corpo de quem
veste, para todos à vista, e somem ao tirar. Os critérios 1 a 6 passaram, e nenhuma linha de "Must never" foi violada
com o conteúdo atual. Elmo e couraça de cobre, ferro e aço de maré continuam sem aparecer e sem se distinguir: é a
pendência do dono já prevista no objetivo da sessão, e por ela a issue não pode ser fechada.

Como foi conferido: servidor real com banco descartável e Chromium; as 9 combinações de corpo e cabelo com 6 formas de
vestir, em captura de frente; 8 pessoas de perto, de frente, de lado e de costas, paradas e correndo; mensagens aplicadas na página com os
quadros avançados à mão e as chamadas do WebGL contadas; leitura da morte, da volta à vila e da entrada na vista no
servidor. `vitest` de cliente, pacotes e `game.test.ts` (368) e `e2e` de `character`, `combat`, `quest` (11) e `crowd`
(1) passaram.

## Findings

Nenhum problema confirmado por sonda.

## Notes

- Conferido e certo: 60 trocas seguidas não deixam nada na placa de vídeo (38 geometrias antes e depois), nem 20 entradas e saídas da vista (41 e 41).
- Conferido e certo: toda combinação fica em uma malha, e a maior tem 5.999 triângulos; a folga é de um triângulo.
- Conferido e certo: o traje fica ao minerar, cozinhar e cair; trocar no meio do clarão de um golpe não o prende aceso; quem troca, morre e sai da vista entre dois quadros cai com a roupa nova.
- Conferido e certo: item sem traje ou desconhecido mostra o traje comum e mantém o cabelo; o capuz não deixa cabelo nem couro aparecer, de frente, de lado ou de costas.
- Pela leitura: quem morre só perde o que vestia ao acordar na vila, na mesma mensagem que o põe lá.
- "O cabelo some enquanto o elmo está vestido" vale para gorro e capuz; com elmo de metal o cabelo continua, porque o elmo não aparece. Faz parte da pendência do metal.
- O capuz esconde também a barba, que é parte do cabelo `bearded`.
- O plano diz colete "verde-oliva"; na tela o tronco é marrom, com a saia oliva e uma ombreira de metal no braço esquerdo, estranha para um "Colete acolchoado".
- O "Gorro de lã" veste um capuz; é a premissa do plano, por ser a única peça gratuita de cabeça.
- Pela leitura: um `model` com cor que não existe (`ranger/7`) lança erro dentro do quadro, em vez de cair no traje comum. Só o teste de conteúdo impede; hoje nenhum item tem isso.
- Pela leitura: `info.meshes` e `info.triangles` dos monstros agora são sempre 0; só testes leem esses números, e nenhum lê os de monstro.
- As escolhas desta fatia (capuz como gorro, metal com traje comum) estão só no plano; `.specs/STATE.md` não as registra.
