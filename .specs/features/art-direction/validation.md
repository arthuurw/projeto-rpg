# Validação do marco "Direção de arte"

Commit validado: `c45edeb`. Comparação "antes": `f97b291`. Data: 2026-12-28/29 (UTC).

## Veredito

**O marco entrega o que foi aprovado. Nenhum defeito encontrado.** Os 46 comportamentos das dez tabelas passaram. Um deles
(cabelo sob o elmo) só pôde ser visto com gorro e capuz, porque o elmo de metal espera o pacote pago. Regras, mapa e
números do jogo não mudaram; testes de queda, carga, chamadas, triângulos e primeira carga estão dentro dos limites.

Há 8 notas. A que mais merece conserto nasceu entre duas fatias: **o som de minerar, forjar e cozinhar ficou no compasso
dos movimentos antigos** (nota 1).

Continuam sem medida, e por isso o portão do marco não está todo fechado: 30 quadros por segundo em notebook simples, a
aprovação da captura lado a lado pelo dono e a opinião dos jogadores.

## Depois da validação

A validação foi feita sobre a branch, antes de integrar, porque a franquia de CI da conta acabou em 2026-12-28. Das 8
notas, 3 foram corrigidas em seguida, com teste: 1 (som no compasso do braço), 3 (contorno no texto de ganho) e 5 (troca no
celular). Ficam para o dono decidir: 2 (cor do metal em espada e escudo), 4 (ícones e roupas), 6, 7 e 8.

## Como foi conferido

- Jogo real no Chromium, com servidor e banco descartáveis: até três pessoas em páginas separadas, e 100 robôs. Janelas de
  1280 x 720, 1920 x 900 e 390 x 844 (celular, em inglês); criação também em 1280 x 600 e 360 x 640.
- Jogado de fato: criar, andar, conversar, comprar, vestir e tirar, trocar entre duas pessoas, minerar, fundir, forjar,
  pescar, cozinhar, missão, banco, matar grumete e marujo, morrer na luta, buscar o túmulo, opinar e sair.
- Nível, itens e lugar de partida foram às vezes postos pelo banco, para não andar horas.
- **Simulado**, por mensagens aplicadas na página: três afogados lado a lado, brilhos e faíscas em cada chão, 60 golpes de
  uma vez, clique no caído, os três metais, os 100 armados. O passeio pelas construções moveu só a câmera da página.
  A aba escondida também foi simulada (`document.hidden` e o evento).
- O contramestre foi visto lutando com outra pessoa à vista; a luta dele não foi levada até o fim.
- Testes existentes, todos verdes: servidor e operação 233, cliente e pacotes 361, navegador 52 (os 15 arquivos de `e2e`).

As capturas ficaram na máquina da sessão; as quatro comparações para o dono estão anexadas à issue `OPE-33`. Abaixo, só o nome do arquivo.

## Comportamentos

| # | Fatia | Comportamento | Resultado | Como foi conferido |
| -- | -- | -- | -- | -- |
| 1 | Character | corpo acima de 6 mil triângulos: script falha, nada entra em `assets` | passou | cópia do script com o limite do cabelo em 3 triângulos: para, e nenhum dos 4 arquivos é gravado; com o limite certo, sai igual byte a byte |
| 2 | Character | 100 pessoas à vista, uma chamada por corpo | passou | 101 corpos, 1 malha cada, 5.870 a 5.999 triângulos; `crowd` verde |
| 3 | Character | pose que o pacote não tem: a mais próxima | passou | minerar e forjar usam o golpe de machado, pescar fica parado com a vara (`m-swing.png`, `43-pescando-perto.png`); ver nota 1 |
| 4 | Character | sem aparência gravada: derivada do id, sempre a mesma | passou | coluna vazia no banco: iguais para a pessoa, para outra e depois de recarregar |
| 5 | Character | arma, escudo ou ferramenta na mão | passou | faca, espada, escudos, picareta e vara vistos na mão; martelo pelo estado da página; ver nota 2 |
| 6 | Outfit | vestir ou tirar: todos à vista veem | passou | loja, gorro, colete, faca e escudo; lido e visto na página da outra pessoa (`07`, `08`, `11`) |
| 7 | Outfit | item sem traje: traje comum | passou | elmo e couraça dos três metais mostram o traje comum (`101-metais-perto.png`) |
| 8 | Outfit | elmo sobre cabelo: cabelo some | passou com gorro e capuz | volta ao tirar; elmo de metal: pendência aceita do pacote pago |
| 9 | Outfit | trabalhando ou morto: o traje fica | passou | pescando e cozinhando com colete e gorro; `e2e/character` |
| 10 | Outfit | pessoa vestida: uma chamada | passou | 1 malha por corpo com 100 vestidos |
| 11 | Appearance | cria sem mexer: vale a sorteada da prévia, `201` | passou | Beto e Vera criados sem mexer; `e2e/appearance` confere prévia e gravado |
| 12 | Appearance | opção que não existe: nada criado, `400 invalid_appearance` | passou | opção inexistente, faltando parte e sobrando parte: 400 e nenhuma linha no banco |
| 13 | Appearance | personagem anterior: derivada do id | passou | como em 4 |
| 14 | Appearance | mudar depois: não existe | passou | a tela avisa "A aparência não muda depois de criada"; nenhum controle no jogo |
| 15 | Monster | três tipos se distinguem por traje e porte | passou | lado a lado, de longe e de perto (`76-tres.png`, `77-tres-perto.png`) |
| 16 | Monster | fora de luta arrastam; em luta correm | passou | no charco, só oscilar e arrastar; correr em luta, por `e2e/character` |
| 17 | Monster | caído fica onde caiu e não recebe clique | passou | marujo morto em luta real (`m-marujo.png`); clique no mesmo ponto: vivo `attack`, caído `walk`; depois some |
| 18 | Monster | alvo invisível do mesmo tamanho | passou | mesmo cilindro no código (raio 0,6, altura 1,8); clique ataca |
| 19 | Scenery | construção cabe na área bloqueada | passou | as 11 vistas (`m-constr1.png`, `m-constr2.png`); teste de contorno verde |
| 20 | Scenery | balcão e forja pelos mesmos quadrados | passou | banco, loja, bigorna, forno e Quitéria usados com clique real |
| 21 | Scenery | árvores e pedras em lote | passou | 28 a 42 chamadas para a cena inteira; `scenery.test.ts` |
| 22 | Scenery | planta de água não bloqueia | passou | mapa idêntico; pessoas e afogados andam entre elas |
| 23 | Terrain | mesma altura de onde se anda | passou | ninguém afunda nem flutua nos dez chãos; teste de altura verde |
| 24 | Terrain | clique cai no mesmo quadrado | passou | 1.200 cliques repetidos nas duas versões, em 8 lugares: 1.100 iguais; nos outros 100 há uma construção, árvore ou pedra a até 1,5 quadrado, cujo desenho mudou; na mina, 150 de 150 |
| 25 | Terrain | texturas se misturam na borda | passou | grama, areia, caminho, lama, terra, rocha e leito (`m-constr2.png`, `m-vaz.png`) |
| 26 | Terrain | água ondula e clareia na margem, sem reflexo | passou | cais, praia, atoleiro e vazante; `e2e/world` confere o movimento |
| 27 | Terrain | minimapa com as cores de antes | passou | lado a lado com a versão antiga (`antes-depois-*.png`) |
| 28 | Atmosphere | sombra do cenário desenhada uma vez | passou | código: `autoUpdate = false`, uma atualização; sombras corretas em todas as capturas |
| 29 | Atmosphere | mancha redonda sob pessoas e monstros | passou | todas as capturas |
| 30 | Atmosphere | nomes e barras legíveis | passou | sobre areia, caminho, sombra, telhado e névoa; ver nota 3 sobre o texto de ganho |
| 31 | Atmosphere | máquina lenta: resolução cai, luz não muda | passou | o quadro foi de 1280 a 512 pixels em 16 s, com a mesma luz |
| 32 | Impact | golpe que acerta: clarão e partículas | passou | luta real e cinco tipos de chão (`m-luta.png`, `m-brilho.png`) |
| 33 | Impact | golpe que erra: sem clarão, aviso de erro | passou | "errou" sem clarão em luta real |
| 34 | Impact | tremor só no próprio golpe | passou | golpe próprio soma 1 tremor; de terceiros, 0 |
| 35 | Impact | movimento reduzido: sem tremor | passou | mesmo golpe com a preferência ligada: clarão sim, tremor não |
| 36 | Impact | muitas lutas: partículas limitadas, uma chamada | passou | 60 golpes de uma vez: 34 chamadas na cena |
| 37 | Impact | página lenta: nenhum golpe some | passou | jogado a 2 a 10 quadros por segundo; `e2e/combat` cobre o golpe que mata |
| 38 | Sound | silêncio antes do primeiro clique | passou | sem áudio e nenhum som pedido até o gesto |
| 39 | Sound | volume e mudo valem na hora e são lembrados | passou | ganho medido: 100 dá 1, 50 dá 0,25, 20 dá 0,04, mudo dá 0; igual depois de recarregar |
| 40 | Sound | aba escondida: silêncio | passou | contexto de áudio suspenso, e volta depois |
| 41 | Sound | som de outra pessoa cai com a distância | passou | outra pessoa minerando: 0,541 a 2 quadrados; 0,379 a 4,5; 0,078 a 11; perto de 0 a 16; nada fora da vista |
| 42 | Sound | limite de vozes; os mais distantes cedem | passou | com 100 pessoas, 16 sons e nunca mais; a ordem, por `sound.test.ts` |
| 43 | Interface | elementos mantêm id, ordem e função | passou | todos os testes de navegador verdes; todas as janelas usadas |
| 44 | Interface | contraste do texto sobre moldura | passou | lido em todas as janelas, em português e inglês; `e2e/interface` mede |
| 45 | Interface | ícones com volume; metais distintos pela cor | passou | os 37 vistos no banco e na bigorna (`52-banco.png`) |
| 46 | Interface | mesma disposição, sem copiar outro jogo | passou | lado a lado com a versão antiga; nada copiado que eu reconheça |

**Contagem: 46 passaram, 0 falharam, 0 sem medida.** O que não dá para medir são três alvos do marco, em "Sem medida aqui".

## Achados

Defeitos: nenhum. Todas as notas abaixo são de gravidade **nota**.

### 1. O som de minerar, forjar e cozinhar não acompanha o braço (Sound com Character). Recomendo corrigir

- **Passos:** na bigorna, "tudo" e Barra de cobre, por 31 s, anotando o instante de cada som.
- **Esperado:** o som na batida. Os documentos aprovados não falam em compasso; quem fala é o código, em
  `apps/client/src/sound/rules.ts`: "the first two follow the arm that is seen".
- **Aconteceu:** 26 sons, um a cada 1,11 s, e o braço completa uma volta a cada 0,967 s. A posição do braço no momento do
  som dá a volta inteira a cada 7 ou 8 batidas: 0,00, 0,19, 0,41, 0,56, 0,73, 0,84, 0,96, 0,10...
- **Causa:** `WORK` guarda as durações dos movimentos antigos. Minerar e forjar: 1,07 s, e o novo `TreeChopping_Loop` dura
  0,967. Cozinhar: 1,6 s, e o novo `Interact` dura 2,0. Além disso, `strokeOf` joga fora a sobra de cada quadro, o que
  atrasa um pouco mais por batida: a 60 quadros por segundo e com a duração certa, ainda seriam cerca de 8 ms.

### 2. As armas e os escudos seguem do pacote antigo, e os três metais são iguais na mão (Character com Interface)

- **Passos:** três pessoas com espada, escudo, elmo e couraça de cobre, ferro e aço de maré.
- **Esperado:** o Design Doc fala em trocar "a arte inteira" e em "equipamento visível", mas a tabela de Character diz que o
  que vai na mão segue "como hoje", e D13 só cobra os metais em cabeça e tronco. Por isso é nota.
- **Aconteceu:** as três são idênticas (`101-metais-perto.png`). O escudo é liso, salmão com borda cinza, enquanto o ícone é
  um brasão da cor do metal (`m-marujo.png`: o escudo é o de aço de maré, de ícone turquesa). O escudo de tábuas aparece
  vermelho e azul.
- **Peso:** com a armadura à espera da compra, nada no mundo mostra o nível de metal de alguém. Tingir espada e escudo
  não depende do pacote pago. `gear.glb` é do KayKit, o pacote dos bonecos antigos.

### 3. O texto de ganho quase some sobre areia ao sol (Atmosphere e Terrain com Interface)

- **Passos:** colher algas em 19,35.
- **Aconteceu:** "+4 Pesca" em verde claro sobre a areia, 1,56 para 1, só com um halo borrado (`172-algas.png`). Os nomes
  ganharam contorno firme; `#gains span` ficou de fora. A cor é a de antes do marco. Sobre grama e na sombra se lê bem.

### 4. Ícone e roupa não combinam (Interface com Outfit)

O gorro de lã é um gorro vermelho no ícone e um capuz marrom no corpo; o colete acolchoado é creme no ícone e couro escuro
com ombreira de aço no corpo (`09-lia-vestida-propria.png`). O capuz é premissa registrada no plano de Outfit.

### 5. No celular, a janela de troca sai da moldura e cobre o painel (Interface)

Em 390 x 844, a janela vai até 170 pixels, a coluna de quem recebe até 198, e o painel começa em 186: ela cobre metade do
botão de mudo (`122-tel-troca.png`). Em 360, cobre 42 pixels. Antes já saía da janela, mas em 390 não chegava ao painel (198
contra 200), e em 360 cobria 28. A troca funciona.

### 6. O clarão chega antes da lâmina (Impact com Character)

Clarão, número e faíscas saem na hora; a espada nova passa pelo alvo cerca de 0,3 a 0,4 s depois (`m-espada.png`, um quadro
a cada 0,1 s). No golpe antigo a diferença já existia (`m-espada-old.png`), mas não havia clarão para denunciá-la.

### 7. Com a câmera bem aproximada, o botão direito só pega o meio do corpo (Character)

De 100 a 160 pixels abaixo do nome abre o menu; na cabeça e nas pernas, não. O raio de 45 pixels é o de antes.

### 8. Nomes que se sobrepõem

"Bigorna" sobre "Armazém do Cais" com a câmera baixa ou aproximada; o nome do veio sobre o de quem minera
(`22-ganho-minerio.png`); o nome do monstro sobre o balão de fala (`m-letras.png`). A disposição vem de antes.

## Medidas

| Medida | Resultado | Limite |
| -- | -- | -- |
| Chamadas com 100 pessoas (`crowd`) | 128 | 400 |
| Triângulos com 100 pessoas (`crowd`) | 772.940 | 1.000.000 |
| Chamadas, 100 com espada e escudo, pior de 8 câmeras | 336 | 400 |
| Triângulos, no mesmo caso | 841.071 | 1.000.000 |
| Triângulos por corpo | 5.870 a 5.999 | 6.000 |
| Primeira carga, da entrada ao mundo | 6.548.484 bytes (6,2 MB) | 30 MB |
| Sons, baixados depois do primeiro gesto | 684.954 bytes | na conta acima daria 7,2 milhões de bytes |
| Testes que derrubam o servidor (`apps/server/test` e `ops/test`) | 233 de 233, 393 s | todos |
| Carga, 100 robôs por 60 s: tick p95 | 31,51 ms (p50 19,68; máximo 44,4) | 200 ms |
| Carga: ordem até confirmação p95 | 596 ms (p50 349; máximo 637) | 1.000 ms |
| Carga: ticks perdidos e robôs caídos | 0 e 0 | 0 e 0 |
| Carga: tráfego por pessoa | 4,39 KiB/s | sem limite |

**Regras do jogo, contra `f97b291`:** `packages/rules` e `map.json` sem nenhuma diferença; receitas, recursos, lojas e
missões iguais. Em `items.json` só entrou `model` em três itens (gorro, colete, capuz); em `monsters.json` só mudou `model`.

## Sem medida aqui

- **Quadros por segundo em notebook com vídeo integrado.** Esta máquina desenha sem placa de vídeo, a 1 a 12 quadros por
  segundo. É a pendência que segura a abertura.
- **O que o dono acha.** Pares prontos para ele julgar, mesma câmera, antes e depois: `antes-depois-praca.png`,
  `antes-depois-charco.png`, `antes-depois-mina.png` e `antes-depois-cais.png`.
- **O que os jogadores acham.** O alfa não abriu.
- **Armadura de metal visível e os três metais de longe:** à espera do pacote pago.
- **O som ao ouvido.** Medi volumes, instantes e contagens; ninguém escutou.

## Observações

- Os avisos `character.exit_refused` e uma saída do servidor com erro no registro dos testes aparecem em testes que passam.
- No celular, o painel cobre metade do personagem, e não há como girar a câmera com o dedo; já era assim.
