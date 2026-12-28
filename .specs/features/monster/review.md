verified_sha: 2d8e7014d187797ac510539bd80a7e323a4a4c97

# Revisão: Monster (OPE-30)

**Veredito: entrega o pedido; nenhuma correção devida.** Os seis critérios e as três linhas de "Must never" passaram.
Nada no visual copia o RuneScape ou outro jogo que o revisor conheça (D14); a única proximidade está nas notas.

Como foi conferido: servidor real com banco descartável e Chromium. Os três tipos lado a lado com pessoas, de longe, de
perto e de lado; 15 segundos do charco de verdade, quadro a quadro; golpe e queda por mensagens aplicadas na página.
`vitest` (552) e `e2e` de personagem e luta (11), com uma luta real até o fim, passaram.

## Findings

Nenhum.

## Notes

- Conferido e certo: de longe, os três se distinguem por cor de roupa e porte (claro e menor, verde, escuro com capuz e maior), e das pessoas pela curvatura e pela pele fria.
- Conferido e certo: no charco, parados só oscilam e andando só se arrastam; o `e2e` confirma que correm em luta.
- Conferido e certo: caem, ficam no lugar e depois somem; uma malha e de 5.991 a 5.996 triângulos cada um.
- Pela leitura: o cilindro do clique não mudou (raio 0,6, altura 1,8) e sai quando o monstro cai; em `monsters.json` só `model` mudou.
- D14, visual: corpo, roupa e animações são os pacotes CC0 de Quaternius já creditados, com cores escolhidas aqui.
- D14, nomes: "Grumete", "Marujo" e "Contramestre Afogado" são palavras comuns, anteriores a esta fatia. Duas buscas na web não acharam monstro do RuneScape com esses nomes; a busca não cobre bem os catálogos do jogo. "Drowned Sailor" aparece em material de Dungeons & Dragons, como expressão comum.
- D14, proximidade: o Minecraft tem um morto-vivo chamado "Drowned", de pele esverdeada. Modelo, traje e porte são outros; vale o dono saber por causa do nome em inglês.
- "Traje gasto" é só um tom sobre a cor: não há rasgo nem sujeira. No marujo o verde continua vivo, e no contramestre o tom (`#dfeaff`) quase não se nota.
- O capuz do contramestre é o mesmo modelo e cor do `keeper_hood`, prêmio da missão; lado a lado, porte, roupa preta e postura ainda os separam.
- Da câmera normal, a pele do contramestre quase não aparece; ele se reconhece pela roupa e pelo tamanho.
- Pela leitura: quem persegue antes do primeiro golpe ainda se arrasta, porque a página só sabe da luta pelo golpe. Já era assim.
- O arranhão dura 1,8 segundo, contra 1 do soco das pessoas, e o número do dano sai no começo dele.
