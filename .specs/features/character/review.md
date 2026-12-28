verified_sha: 074114fda9ca88b0916d6c7a77948cef4870a3fd

# Revisão: Character (OPE-27)

**Veredito: entrega o pedido, com três correções devidas.** Toda pessoa tem corpo adulto e vestido, em uma chamada e
até 6 mil triângulos, e anda, luta e trabalha. Faltam: quem morre não chega a cair na própria tela (critério 6); o
script de arte, ao falhar, já gravou parte da arte ("nada entra em `assets`"); e um quarto das mulheres aparece com a
cabeça careca e manchada. Os critérios 2, 4, 5 e 7 passaram. O 1 passou no limite e na recusa. O 3 passou, salvo a morte.

Como foi conferido: servidor real com banco descartável e Chromium, com uma morte real na luta; quadros avançados à mão
na página, a 50 ms cada, com captura de cada pose; script de arte rodado em uma cópia fora do repositório; versão
anterior (`d20842e`) montada para comparar. `e2e/character`, `combat` e `crowd` (10) passaram.

## Findings

1. **Quem morre não cai: acorda na vila ainda em pé (critério 6; "morre no mundo").** O servidor deixa a pessoa no chão
   por um tick, 600 ms (`death.ts`, `bury`). A animação nova, `Death01`, dura 2,4 s e só derruba o corpo perto de 1 s;
   a antiga, `Death_A`, durava 0,8 s. `characters.ts` toca a nova na velocidade do pacote.
   - Sonda 1: morte real, com 1 de vida, contra um afogado em 82,50. Retorno: corpo em `die` no instante 3555 ms e em
     `idle`, já em 44,45, aos 4074 ms: 519 ms de queda.
   - Sonda 2: altura da cabeça em relação à de quem está parado, 600 ms depois de morrer. Retorno: nova 84%, antiga
     28%, já no chão. A nova só passa de 30% para baixo a 1,0 s. A captura aos 600 ms mostra a pessoa de pé, com os
     joelhos dobrados; aos 1200 ms, deitada.

2. **O script que falha deixa arte nova em `assets` (pedido: "o script de arte falha e nada entra em `assets`").**
   `people.ts` grava `people.webp` antes de reduzir qualquer parte, e `male.glb` antes de reduzir as de `female.glb`.
   Uma falha deixa imagem e corpo novos ao lado de corpo e animações antigos.
   - Sonda: na cópia, sem os quatro arquivos, limite do cabelo baixado para 3 triângulos. Retorno: o script para com
     `parted does not come down to 3 triangles`, e `people.webp` (308.186 bytes) está em `assets`.
   - Com o mesmo limite só no corpo feminino: a mesma parada, e ficam `people.webp` e `male.glb` (631.192 bytes).

3. **Mulher de cabelo `cropped` aparece careca, com manchas de cabelo na testa e nos lados.** `STYLES` usa `Hair_Buzzed`,
   feito para a cabeça masculina, nos dois corpos; no feminino, o couro cabeludo passa por cima dele. O pacote traz
   `Hair_BuzzedFemale`. Atinge 127 de 468 mulheres entre os ids `p1` a `p1000`, e se vê na distância normal de jogo.
   - Sonda: parte da área externa do cabelo que fica sob a cabeça, em `female.glb`. Retorno: 57% (no masculino, 6%).
     Com a cabeça sem redução, 61%: a causa não é a redução. Com `Hair_BuzzedFemale`, 6%.

## Notes

- Conferido e certo: o script, rodado com os pacotes, devolve os quatro arquivos iguais aos gravados, byte a byte (D15).
- Conferido e certo: 100 pessoas à vista dão 128 chamadas e 680 mil triângulos; cada pessoa, 1 malha e até 5.999 triângulos.
- Conferido e certo: 4 levas de 30 pessoas armadas que entram, apanham e saem não acumulam geometria nem textura; vestir uma pessoa leva 1,9 ms.
- Conferido e certo: ids reais (`p1`, `p2`...) espalham as aparências: 91 diferentes nas 100 primeiras pessoas.
- Conferido e certo: espada, faca, escudo, picareta, martelo e vara ficam na mão e a acompanham; golpe, soco, apanhar, minerar, forjar e cozinhar têm pose própria.
- Os escudos de metal ficam entre o corpo e o braço, com a mão e o antebraço à vista na face de fora; na versão anterior já era assim.
- A túnica masculina tem manchas nos ombros e nas mangas, da camada de baixo que atravessa a de cima; só se vê de perto.
- Pela leitura: quem vê a morte de outra pessoa sem ver a vila assiste à queda inteira, porque o corpo que saiu da vista fica 2,5 s; o achado 1 é de quem morre, e de quem vê os dois lugares.
- Pela leitura: pessoas só correm, como antes; a animação de caminhar das pessoas existe e nunca é usada.
- A altura do nome passou de 1,9 para 2,05 também nos afogados, cujo corpo não mudou: nome e barra de vida ficam um pouco mais longe da cabeça deles.
- O teste de aparência usa ids no formato UUID, mas os do jogo são `p` mais o id do personagem; o resultado é bom nos dois.
