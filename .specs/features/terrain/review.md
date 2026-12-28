verified_sha: a78f2e4bf19c35e866ae389e0a38fdc41ec1afc8
fix_pass_sha: 2454c24d2e282a1de3b7967c82c2c7fe1fc0c0cd

# Revisão: Terrain

**Veredito: quase.** Entrega o pedido, com três defeitos visuais a corrigir antes de integrar; o primeiro é o que pesa.
Altura, clique, minimapa, orçamento da cena, movimento da água e script de arte conferem com o pedido e com o plano.

Li todo o código desde f97b291, joguei em um servidor com banco descartável (`startGame`) em 1280 por 720, e comparei com o
cliente de f97b291, compilado em pasta de rascunho e servido por `STATIC_DIR`. Sondas e capturas estão em
`/tmp/claude-0/s/972899552694/scratchpad/review-terrain`, fora do repositório.

## Findings

1. **A água entre a praia e o leito seco sumiu da tela, e ficou uma barreira que não se vê** (critério 2; "cada tipo de chão tem
   textura" e "Minimapa: mantém as cores atuais"). Quadrados de água cercados de areia e leito têm os quatro cantos acima do nível
   do mar, e por isso a malha da água não aparece neles. Antes o próprio chão era azul (`0x2f5d73`); agora `GROUND.water.color` é
   `0x7f775a`, e a faixa parece areia molhada. O quadrado segue bloqueado e azul no minimapa.
   - Sonda: contagem no mapa → 27 dos 2.372 quadrados de água, quase todos na linha que separa a praia do leito
     (`37,72` a `59,76` e `60,75` a `74,74`).
   - Sonda: em `70,71`, clique em `70,73` → o personagem para em `70,72`, na versão nova e na antiga. Na captura antiga há um canal
     azul ali; na nova, só areia escura (`shots/par-faixa.png`, antiga à esquerda).
   - O mesmo vale, mais fraco, para 5 dos 74 quadrados de atoleiro (`74,48`, `80,50`, `76,52`, `84,52`, `89,54`): a mancha escura
     nítida virou sombra difusa.

2. **Tufos atravessam o degrau das construções** (critério 9: "não nascer sob construção"). `detailsAround` só pula quadrado
   bloqueado, mas o modelo de algumas construções passa da área bloqueada.
   - Sonda: raio vertical em cada um dos 4.538 detalhes do mapa contra os modelos do cenário → 16 têm uma peça de construção a menos
     de 0,5 acima: mercado 5, farol 4, taverna 4, casa 2, destroços 1. Exemplos: `11.9,51.8` (farol, coberto a 0,27) e
     `37.4,42.3` (taverna, a 0,17).
   - Na tela: pontas de capim saem da soleira do farol (`shots/z.png`, ampliação de `shots/grama-areia.png`).

3. **Cantos brancos e retos na margem da água** (critério 6, "espuma na margem"). Em cerca de metade dos cantos da margem a espuma
   vira um triângulo branco cheio, de ponta reta, em vez de uma linha. No canto cuja diagonal aponta para a água, o chão desce em
   linha reta, mas a profundidade lida da textura cresce com o quadrado da distância e fica perto de zero em boa parte do triângulo.
   - Na tela: visível nas três poças do atoleiro (`shots/par-atoleiro.png`) e na praia do farol (`shots/par-margem.png`). Na versão
     antiga não havia.

## Notes

- Critério 2, "borda entre grama e areia → metade de cada": pela fórmula do shader sobre a textura real, a areia fica com 66% na borda, o caminho com 60% e a lama com 44%; a metade cai a menos de 0,1 quadrado da borda, e não se nota na tela.
- Critérios 3 e 4 confirmados contra f97b291: `heightAt` igual em 471.000 pontos, malhas de clique idênticas e 2.500 raios de câmera sorteados no mesmo quadrado; na tela, cliques em caminho, cais, mar e leito também conferem.
- Clique em `32,44` (grama, ao lado da taverna) leva a `32,45`, igual na versão nova e na de f97b291: não é desta mudança.
- Critério 5 confirmado: as dez cores do minimapa são as de f97b291.
- Critério 1 confirmado: refeito em rascunho, `ground.webp` sai byte a byte igual, e sem `Ground051.zip` o script para com erro.
- Critério 7: o mar avança e não salta após 3 s sem desenhar (teste existente); não testei com a aba de fato escondida.
- Critério 10: 100 pessoas à vista dão 128 chamadas e 535.756 triângulos, e a primeira carga passa no teste de 30 MB; 63 testes do cliente e do conteúdo e 7 de navegador (`crowd` e `world`) passam. O resto da suíte não foi rodado.
- O plano pede detalhe em "areia, terra e lama"; o leito seco também recebeu pedrinhas, o que é coerente com o resto.
- Suspeita não testada: o shader do chão chama `texture` dentro de um `if` que varia por pixel, onde o GLSL não define a derivada; placa de vídeo real pode mostrar riscos nas bordas. Vale olhar na medição do dono.
- Suspeita não testada: as texturas passam por `getImageData`; navegador que embaralha a leitura do canvas, como o Firefox com `resistFingerprinting`, pode mostrar ruído no chão.
- `Stage.load` espera as texturas para só então pedir os modelos, e a primeira carga ganha uma ida ao servidor em série.
