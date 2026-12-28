verified_sha: 9362e358fb389422ed355a1c5cd798c1f39f83a4
fix_pass_sha: df6f245b021e398e49fed68aeb4998e553f32085

# Revisão: Sound (OPE-35)

**Veredito: entrega o pedido no uso normal, com correções pequenas devidas.** Silêncio antes do gesto, volume, mudo,
lembrança, distância, limite de vozes, ambiente e créditos funcionam. O critério 7 falha em dois casos (achados 1 e
2), o critério 1 não tem som molhado (3), e o "mais distantes cedem" do pedido virou "mais fracos cedem" (4). Nada
perde dado nem impede de jogar.

Como foi conferido: servidor real com banco descartável, Chromium, duas pessoas. Andei da praça ao cais e à mina,
comprei, coletei alga com outra pessoa olhando e matei um grumete. O volume foi medido na saída do contexto de áudio,
não só no estado do `?debug`. Aba escondida foi simulada na página: `document.hidden`, o evento e os quadros parados.
Os arquivos foram decodificados no Chromium. `sound.test.ts` e `credits.test.ts` passaram (14); não rodei
`e2e/sound.spec.ts`.

| Critério | Resultado | O que foi visto |
| --- | --- | --- |
| 1 passos | difere | madeira, duro e macio certos; molhado não existe (achado 3) |
| 2 golpes | passa | na luta real: 11 socos, 7 erros, 1 queda; arma só pelo teste |
| 3 trabalho e ganhos | passa | pesca ouvida por quem faz e pela vizinha; coleta, moeda, nível e clique tocaram; mina, forja e cozinha só pelo teste |
| 4 distância | passa | cai até zero a 16 quadrados |
| 5 vozes | passa | teto de 16; ver achado 4 quanto ao pedido |
| 6 antes do gesto | passa | sem contexto de áudio nem som; arquivos que faltam lidos só no código |
| 7 aba escondida e saída | difere | achados 1 e 2; golpes dados com a aba escondida não tocaram depois |
| 8 ambiente | passa | cais: mar 0,98; praça: vila 1; mina: zero |
| 9 controle | passa | começa em 50; volume 100, 50 e 0 medem 0,0237, 0,0067 e 0; mudo mede 0; guardado no navegador |
| 10 carga e créditos | passa | 678 KB nos dois arquivos, pedidos depois do gesto; oito acervos CC0, com os autores citados |

## Findings

1. **Quem perde o personagem para outra conexão continua ouvindo o mundo (critério 7, "sai do mundo THEN o som SHALL
   acabar").** O som só acaba com o botão Sair. Quando o servidor encerra a conexão de vez, nada chama
   `SoundControl` nem `Speaker.stop`, e a página velha toca até ser recarregada. Pelo código, vale igual para
   `banned`, `signed_out`, `closed` e `outdated`, e quem estava trabalhando à vista segue batendo sem fim.
   - Sonda: pessoa na praça, som ligado; o mesmo personagem aberto em outra página.
   - Retorno, na página velha, visível, 12 s depois de "Este personagem foi aberto em outro lugar.": contexto
     `running`, saída em 0,0066, a mesma de quem joga na praça.

2. **O que se andou com a aba escondida toca na volta (critério 7, "o que aconteceu nesse tempo SHALL não tocar
   depois"). Menor.** A fila `noises` é esvaziada, mas os passos vêm de `Motion`, que guarda até 8 quadrados e os
   percorre em cerca de um `tick` quando os quadros voltam; `Ears` os ouve como passos de agora.
   - Sonda: aba escondida; alguém anda 6 quadrados e para; aba visível. Repetida duas vezes, com controle parado.
   - Retorno: 4 passos novos em cada vez (`step_hard` +2, `step_soft` +2); no controle, nenhum.

3. **Lama e leito não soam molhados (critério 1, "lama e leito → molhado"). Menor.** Usam as mesmas quatro gravações
   de grama e areia, só mais lentas.
   - Sonda: um passo em cada chão, por `Ears`.
   - Retorno: leito `step_soft` a 0,78; brejo `step_soft` a 0,70; areia `step_soft` a 0,90; grama `step_soft` a 1,05.
     A variação ao acaso é de 5%. O acervo de água do rubberduck já é usado na pesca, mas usá-lo em passos quebraria
     "um autor por família": a escolha precisa constar do plano, que diz "None" em diferenças.

4. **Um som mais distante toma a voz de um mais próximo (pedido: "há um limite de vozes; os mais distantes cedem").
   Menor.** A voz é disputada pelo volume já multiplicado pelo tipo de som, e o passo vale 0,35 contra 0,6 da mina. O
   código cumpre o critério 5 ("o mais fraco cede"), que diverge do pedido sem dizer.
   - Sonda: 16 passos ao lado de quem joga, a 1 quadrado, ocupam as vozes; alguém minera a 4 quadrados.
   - Retorno: a mina (0,411) tocou e cortou um passo (0,350).

## Notes

- Coletar e subir de nível no mesmo golpe toca só o nível; o critério 3 pede som para os dois, e o teste fixa só um.
- Pelo código, morrer e acordar na vila entre dois quadros cala o golpe que matou: a distância é medida da vila. É o caso do achado 2 da revisão de Impact.
- Com o volume em 0, o botão mostra som ligado, e tirar o mudo continua mudo.
- "Metade" no controle vira um quarto do ganho (`volume ** 2`); é intencional e comentado.
- Sem conexão, enquanto tenta voltar, ambiente e trabalho de quem estava à vista continuam tocando.
- Um som cortado ao meio pela aba escondida termina quando ela volta, porque o contexto só é suspenso.
- `noises` cresce sem limite enquanto a aba fica escondida, como já acontece com `hits`.
- À vista, no canto da tela, alguém pode estar a mais de 16 quadrados em linha reta e andar em silêncio.
- Um clique dado enquanto o mundo carrega não conta: o som espera o gesto seguinte.
- O pacote do Kenney traz licença; os do rubberduck não. A prova deles é a página do OpenGameArt, conferida hoje.
