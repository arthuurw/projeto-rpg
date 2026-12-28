verified_sha: dd50efcf6a95341116d44fbd772abce526ca88ca
fix_pass_sha: 8e01ed68b4635fcb54c42c71279d663f3cdd8681

# Revisão: Interface (OPE-36)

**Veredito:** aprova com uma correção. O que foi pedido está construído em todas as telas da lista, a disposição é a de antes e nada deixou de funcionar no que foi exercitado. Um texto descumpre o critério 5: o número da vida sobre a barra verde, no estado normal do jogo.

Como foi conferido: jogo aberto no Chromium contra `startGame()` (banco descartável, entrada falsa), em 1280x720 e 800x600; entrada também em 390x700, 600x300 e 2560x600, e opinião em 390x700. Mochila cheia, loja, banco, bigorna, forno, conversa, troca, morte, túmulos e manutenção foram mostrados com mensagens aplicadas por `rpg.state.apply`, não por jogo real. O "antes" é a mesma página com a folha de estilo de 93536bd trocada no navegador. `## Answers` está vazio: não há resposta a cobrar.

## Findings

1. **O número da vida quase não se lê com a vida cheia** (critério 5; "Texto sobre moldura: contraste suficiente para leitura"; linha "texto ilegível" de Must never).
   - Sonda: personagem recém-criado, sem estado simulado; captura com o texto transparente, e a cor computada do texto comparada com os pixels atrás dele.
   - Resultado: `#health-text` "10 / 10", creme `#f4e6c4` sobre o verde `#6fbf5a`: **1,83 para 1**, onde o plano pede 4,5. Com "20 / 20", o mesmo valor. Com "7 / 20" o texto cai sobre o vermelho escuro e passa. A sombra do texto, que a medida não conta, ajuda pouco: na captura ampliada o número segue apagado.
   - Causa: `apps/client/src/style.css`, `meter` e `#health-text`. O verde já era esse antes, mas o critério vale para cada tela. O teste novo não acusa porque procura o fundo nos elementos pais, e a barra é irmã do texto: ele mede contra a madeira.

Nenhuma linha `differs`: não há captura que obrigue esta funcionalidade.

## Notes

- Contraste: nos demais textos ativos das telas abertas em 1280x720, medidos contra os pixels reais do gradiente, nada ficou abaixo de 4,5, salvo pontos da quantidade sobre o ícone (mediana acima de 12). Ficaram de fora os botões desabilitados e os textos sobre o mundo (nomes, ganhos, aviso de morte).
- Testes: 24 de 24 passaram em `base`, `session`, `inventory`, `social`, `quest`, `feedback` e `interface`; nenhum teste anterior foi alterado no diff. Não rodei `combat`, `skills`, `world`, `crowd`, `sound` nem `operation`.
- Ícones: rodar `scripts/assets/icons.ts` em pasta à parte refaz os 37 arquivos idênticos aos gravados; cobre, ferro e aço de maré têm a mesma forma e cores distintas.
- Minérios no chão do mundo: a cor do metal ocupa pouco da pedra, e os três se parecem de longe; o nome acima os separa.
- Disposição: janelas nos mesmos lugares e na mesma ordem. O painel da direita com a mochila cresceu 19 pixels (de 645 para 664) e passa a rolar em janelas com menos de 688 pixels de altura, antes 669.
- Paisagem: cobre a janela em todos os tamanhos testados; em 2560x600 o farol sai do quadro e ficam mar, casas e barco.
- Diário: a missão concluída perdeu o esmaecido (`#journal .done`); hoje só o texto "Concluída." a distingue. Há uma missão só.
- Rádio marcado na opinião usa o azul do navegador, fora do tema.
- Plano: a linha "parecer cópia" diz "desenhos próprios, feitos por script", mas `frame.svg` e `harbor.svg` são escritos à mão. D15 aceita ("feito para este projeto") e `CREDITS.md` os registra; o texto do plano é que está impreciso.
- D14, semelhança: comparei os 37 ícones, a moldura, a paisagem, a paleta e a disposição com o que conheço de Old School RuneScape, RuneScape 3 e RPGs do gênero, de memória, sem abrir imagens deles. Não reconheci desenho copiado: os ícones evoluem as silhuetas que o projeto já tinha, e o farol é do cenário da missão.
- D14, para o dono saber: minimapa no alto à direita, mochila de 4 por 7 (28 espaços) abaixo dele e chat embaixo à esquerda lembram o Old School RuneScape. Vem de antes e a fatia manda manter, mas a madeira escura aproxima mais o conjunto do que o azul de antes.
