verified_sha: bb4e444f9baf17b8c0b018a28e87185999b5c1e2
fix_pass_sha: 71606a649bbe99f7ede0b0e636e7edebc07994db

# Revisão: Atmosphere S2 (OPE-37)

**Veredito: o custo caiu como pedido; a cara ficou quase igual, com uma ressalva nas sombras.** O critério 7 passa. O
critério 8 passa em copas, lugares e cores, mas a beira das sombras mudou (achado 1). Os cliques não mudaram.

Como foi conferido: `c7891a5`, `bb4e444` e `e7ff97b` compilados em cópias separadas, cada um com servidor e banco
descartável, Chromium sem placa de vídeo, 900 x 700. 56 quadros parados por versão (vila, mina, charco, cais, floresta,
bosque, farol e taberna; inclinação de 0,35 a 1,35; distância de 6 a 26), sem pessoas e com o mar no mesmo instante,
comparados ponto a ponto; `pickAt` em 17.920 pontos; tempo por quadro medido depois de a suíte de navegador terminar
(52 de 52 passaram).

| ms por quadro, nesta máquina | `e7ff97b` | `c7891a5` | `bb4e444` | `bb4e444` com as cinco leituras |
| --- | --- | --- | --- | --- |
| praça, câmera inicial | 102, 102 | 135, 128 | 93, 94 | 111 |
| praça, câmera baixa | 121, 122 | 230, 213 | 144, 140 | 175 |
| floresta, câmera baixa | 101, 103 | 265, 239 | 153, 147 | 197 |

## Findings

1. **A beira das sombras ficou dura e serrilhada, e apareceram riscos em copas (critério 8; "sem mudar a cara").
   Menor.** A leitura única de sombra tira a suavização. Vale para todo jogador, também para quem tem placa de vídeo.
   - Sonda: quadro `village-west15` (45,45; inclinação 0,4; yaw -1,57; distância 15), recorte 80,0 a 220,120. Retorno:
     a sombra no telhado, de beira macia em `c7891a5`, vira degraus retos.
   - Sonda: quadro `grove-low6` (25,34; 0,35; 0; 6), recorte 270,310 a 450,440. Retorno: faixas diagonais claras e
     escuras nos galhos do pinheiro, que `c7891a5` não tem.
   - Causa isolada: `bb4e444` com as cinco leituras de volta devolve os dois recortes ao de antes, e os pontos que
     diferem (mais de 16 em 255) caem de 0,34% para 0,08% na média dos 56 quadros.
   - Imagens (base, cinco leituras, atual): `/tmp/claude-0/-home-user-projeto-rpg/bb6609cb-3437-5113-8023-bee3917d38c7/scratchpad/review/shots/t6.png` e `/tmp/claude-0/-home-user-projeto-rpg/bb6609cb-3437-5113-8023-bee3917d38c7/scratchpad/review/shots/t5.png`.
   - O preço de desfazer é o da última coluna: com as cinco leituras, a praça com câmera baixa (175) já não fica mais
     perto de `e7ff97b` do que de `c7891a5`.

## Notes

- Cliques: os 17.920 resultados de `pickAt` são iguais em `c7891a5` e `bb4e444`.
- O custo caiu, mas não voltou: com câmera baixa, a floresta segue cerca de 45% acima de `e7ff97b`, e a praça, 17%.
- A ordem de pintura do chão e o mipmap único, juntos, mudam pouco: no máximo 0,35% dos pontos de um quadro; não vi emenda nem chão por cima de peça.
- Retrato: não usa sombra e não chama `prepare`; a troca no texto da biblioteca não o alcança (pela leitura e pela suíte).
- `Must never`: continua uma passada, sombra desenhada uma vez, e nomes e barras são da página, fora do que mudou.
- `softenShadowsCheaply` endurece a sombra em vez de suavizar; o nome engana.
- Não conferido: câmera em movimento (cintilação da beira dura ou do mipmap) e máquina com placa de vídeo.

---

verified_sha da revisão anterior (OPE-33): 5e4fc034bdb239c4c1de5374f5b50bbfbb58346d

# Revisão: Atmosphere (OPE-33)

**Veredito: entrega o pedido.** Sol baixo a oeste, sombras compridas e azuladas, névoa quente e contraste, em uma
passada. Um achado menor no critério 4: a parte gasta da barra de vida some sobre telhado na sombra. Os critérios 1, 2,
3, 5 e 6 passaram.

Como foi conferido: servidor real com banco descartável e Chromium, com capturas da vila, da mina, do charco, do cais e
do farol em vários zooms e inclinações, ao lado de `e7ff97b`; golpes aplicados na página por `rpg.state.apply` para
mostrar as barras; tempo por quadro medido nas duas versões com a mesma câmera. `e2e` de mundo, multidão e combate
passaram.

## Findings

1. **A parte gasta da barra de vida se confunde com telhado na sombra (critério 4; `Must never`, linha 3). Menor.** O
   plano diz que nomes e barras têm "contorno próprio"; os nomes têm, a barra (`#names meter`) não.
   - Sonda: pessoa em 37,39, câmera ao norte, atrás do telhado de `home_b` em 35,34, vida 2 de 10. Barra gasta em
     `rgb(90, 36, 32)` sobre telha em `rgb(69, 30, 22)` a `rgb(83, 41, 31)`.
   - Retorno: na captura só se vê o pedaço verde; não dá para saber quanto falta. Na versão anterior, no mesmo lugar, a
     barra inteira aparece sobre o cinza da chaminé. Sobre telhado ao sol, grama e névoa, continua legível.

## Notes

- Conferido e certo: nomes de pessoas, monstros e lugares legíveis na névoa, na sombra e sobre os telhados, pelo contorno escuro.
- Conferido e certo: a sombra é desenhada uma vez, antes de a página se conectar, então nada passageiro fica gravado nela; pessoas e monstros seguem com a mancha redonda.
- Conferido e certo: as sombras batem com os modelos novos, com os vãos das folhas, e caem para leste e norte, do lado oposto ao sol.
- Conferido e certo: o fim do mundo se desfaz na cor do céu, sem linha visível; `Sharpness` não mudou e não toca na luz.
- Custo por quadro nesta máquina, sem placa de vídeo, 900 x 700, nas duas fatias juntas: praça na câmera inicial, de 116 para 136 ms; praça com câmera baixa, de 215 para 375; floresta, de 147 para 235; charco, de 143 para 176 a 234. Pesa na medição em notebook, ainda pendente.
- As calças bege das pessoas ficam da cor de pele no lado do sol: de longe parecem pernas nuas. Antes liam-se como pano.
- Quem está na sombra de uma casa segue iluminado pelo sol: os corpos não recebem sombra, como antes, mas o contraste novo deixa isso mais visível.
- Pela leitura: os ícones de itens no chão e o anel do clique também passam pelo ajuste de tom, e saem um pouco diferentes dos da mochila.
