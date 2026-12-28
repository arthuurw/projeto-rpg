verified_sha: 5e4fc034bdb239c4c1de5374f5b50bbfbb58346d

# Revisão: Scenery (OPE-31)

**Veredito: entrega o pedido, com uma correção devida.** As 11 construções, as árvores, as pedras e os objetos estão
texturizados, nos mesmos lugares e dentro da área bloqueada. Falha um `Must never`: a casa `home_a` e a forja escondem
quem anda atrás delas bem mais do que antes (achado 1, critério 2). Os outros três achados são menores. Os critérios 1,
3, 4, 5, 6 e 7 passaram; o 8 passou, salvo a nota sobre a gravação dos dois arquivos.

Como foi conferido: servidor real com banco descartável e Chromium, com capturas das 11 construções por quatro lados,
em mais de um zoom e inclinação, ao lado de `e7ff97b` construído em outra pasta; os mesmos módulos do cliente numa
página à parte, para ver de perto; e contas de raio sobre os dois arquivos de arte, na posição em que o mapa põe cada
objeto. `e2e` de mundo, ofícios, missão, mochila, multidão e combate: 23 de 23.

## Findings

1. **`home_a` e a forja escondem quem está atrás muito mais do que antes (critério 2; `Must never`, linha 3).** A
   altura foi de 4,19 para 5,85 m em `home_a` (+40%, três casas) e de 4,12 para 5,32 m na forja (+29%). O teste não vê
   porque usa um limite só, 6,2 m, para tudo que não é torre, capela ou taverna.
   - Sonda: raios da câmera aos pés, peito e cabeça de uma pessoa em cada quadrado livre a até 8 quadrados da
     construção, em 8 direções, distância 15, inclinação inicial (0,9). Conta quem fica com os três pontos cobertos.
   - Retorno, antes e agora: `home_a` 14 e 80, 14 e 80, 14 e 72; forja 8 e 41. Com a câmera baixa (0,35): `home_a` 109 e
     303, forja 57 e 236. `home_b` sobe pouco (67 e 78), a capela também (57 e 64); torre, mercado, mina e taverna
     escondem menos que antes.
   - No jogo, com a câmera inicial: em 35,51, atrás da casa de 33,53, a pessoa aparecia em parte ao lado da chaminé;
     agora some inteira sob o telhado, e só resta o nome.

2. **Clique no chão visto pelos vãos das folhas vai para a árvore.** O desenho fura a folha, mas `pickAt` acerta o
   retângulo inteiro dela. Antes a copa era sólida, e o que se via era o que se clicava.
   - Sonda: o mesmo clique nas duas versões, lendo o `intent` enviado. De 45,40, no pixel 603,117, onde se vê grama:
     antes `walk 48,25`, agora `walk 48,30`. De 45,47, no pixel 293,550: antes `42,51`, agora `42,52`.
   - Em 73.080 pontos de tela, de 15 lugares, 545 cliques que iam ao chão visível agora vão à árvore: cerca de 1 em 90
     dos que caem no chão. Em 215 deles o erro é de 5 quadrados ou mais. Clique em chão sem nada na frente: nenhum
     mudou, em 48.459.

3. **Cristais soltos no ar nos 14 veios.** A pedra nova é mais estreita e mais alta, e os cristais ficaram onde estavam.
   - Sonda: distância de cada cristal à pedra. Três dos seis não a tocam, com vãos de 2 a 12 cm; com a pedra antiga,
     todos tocavam. A captura do veio em 70,21 mostra os três no ar.

4. **O telhado atravessa a boca das chaminés de `home_b`, da forja e, menos, da taverna.** Elas ficaram baixas: vê-se
   um "U" de pedra com telhas dentro. Na forja, a cumeeira passa por cima, e a pedra fura as telhas da frente.
   - Sonda: altura do telhado dentro do contorno da chaminé. `home_b`: topo dela a 4,84 m e telhado até 5,24 m; forja:
     5,22 e 5,32; taverna: 6,67 e 6,91. O telhado passa do topo em 32%, 36% e 15% da área. `home_a`: 0%.

## Notes

- Conferido e certo: cortando os triângulos em 1,9 m, e não só olhando os cantos, nenhuma construção ou objeto passa mais de 0,15 da área bloqueada; antes passavam até 1,5. Acima disso, os beirais avançam até 0,47.
- Conferido e certo: banco, loja, bigorna, forno, veios, cardumes e Quitéria respondem ao clique. A bigorna passou de 48 para 42 das 48 câmeras testadas, e a loja, de 47 para 44.
- Conferido e certo: `map.json` não mudou, e a planta de água não bloqueia; com 100 pessoas, 128 chamadas e 774 mil triângulos.
- Conferido e certo: o script, com os dois pacotes, gera os mesmos bytes dos arquivos do repositório; sem pacote ou sem `ffmpeg`, não grava nada.
- D14: nada na vila lembra RuneScape ou outro jogo conhecido em nome, forma ou disposição; são as peças do pacote CC0 em casas comuns de enxaimel.
- O script grava dois arquivos, um depois do outro: com `scenery.webp` impossível de gravar, o `scenery.glb` novo já tinha ficado.
- Capela: as janelas dos lados da torre ficam meio enterradas no telhado da nave, com as folhas da janela por cima das telhas.
- Mina: uma ponta de pedra aparece dentro da entrada, e de lado se vê que o escuro dela é uma placa solta, com vão até a pedra.
- Barraca: a ponta da cama atravessa o pano escuro do fundo.
- As copas avançam até 0,88 sobre os quadrados vizinhos na altura de quem passa; antes, 0,72. O plano só mede o tronco.
- A lápide que surge durante o jogo não faz sombra, como antes, embora `piece` a ligue: a sombra é desenhada uma vez.
- Nenhuma face virada nem buraco nas paredes: raios de 48 direções só acharam o avesso das telhas da cumeeira e o fundo aberto da barraca.
