verified_sha: 5e4fc034bdb239c4c1de5374f5b50bbfbb58346d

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
