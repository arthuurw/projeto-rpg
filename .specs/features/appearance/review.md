verified_sha: 2d8e7014d187797ac510539bd80a7e323a4a4c97

# Revisão: Appearance (OPE-29)

**Veredito: entrega o pedido, com três correções devidas.** A porta sem volta resistiu: coluna, ids, validação,
personagem antigo, página antiga, reconexão, reinício e volta de versão estão certos. Os oito critérios e as quatro
linhas de "Must never" passaram. Os três achados são de tela pequena (dois) e de exclusão de conta (um).

Como foi conferido: servidor real com banco descartável, Chromium com janelas de 1280 x 720 a 320 x 568, teclado,
pedidos diretos a `POST /characters`, leitura da coluna no banco, e o servidor de `f97b291` (migrações até a 009)
sobre o banco já migrado. `vitest` (552) e `e2e` de aparência, personagem e luta (13) passaram.

## Findings

1. **Em janela pequena, o painel de criação cobre o "Sair".** Quem entrou pelo serviço errado não consegue voltar, que
   é a regra escrita em `entry.ts` ("has to be able to go back"). Em 390 x 664, o toque onde ele está cai em "Criar
   personagem". A causa é o painel ter crescido até 96% da altura (`#entry:has(#create:not([hidden]))`).
   - Sonda: clique em "Sair" na tela de criação, e o que está no ponto dele.
   - Retorno: em 390 x 664, o clique não chega: `<button id="create-submit"> … intercepts pointer events`; em 740 x 360,
     quem o recebe é a prévia. Fica todo coberto também em 760 x 600, 360 x 640 e 320 x 568; em parte, em 1024 x 600 e
     390 x 740. Livre em 1280 x 720 e 390 x 844.
   - Controle: em `f97b291`, antes do marco, fica livre nos nove tamanhos, e o clique funciona nos dois testados.

2. **Em tela baixa, a recusa aparece fora da vista.** O aviso fica no topo do painel e o botão no fim, agora com
   rolagem entre os dois. Quem escolhe um nome em uso toca em "Criar personagem" e parece que nada acontece.
   - Sonda: nome já em uso, clique em "Criar personagem".
   - Retorno: em 320 x 568, o painel vai de 11 a 557 e o aviso "Este nome já está em uso." está em -260; em 740 x 360,
     painel de 7 a 353 e aviso em -211. Visível em 390 x 664, 1366 x 600 e 1280 x 720.

3. **Excluir a conta deixa a aparência gravada.** O TDD, seção 7, diz que ela "sai junto com o personagem na exclusão da
   conta". `deleteAccount` mantém a linha do personagem, só troca o nome, e não limpa a coluna nova. Dano pequeno: a
   aparência não identifica ninguém.
   - Sonda: criar com `regular_b, buns_red, tone_2`, chamar `deleteAccount` e ler a linha.
   - Retorno: `name: 'Jogador#4', provider: 'deleted', appearance: {body: 'regular_b', hair: 'buns_red', skin: 'tone_2'}`.

## Notes

- Conferido e certo: aparência válida dá `201` e é gravada; ausente ou `null` dá `201` com coluna vazia; 16 formas erradas (parte a menos ou a mais, lista, número, texto, id inexistente, `__proto__`) dão `400 invalid_appearance` e nenhuma linha.
- Conferido e certo: a mesma aparência para o dono e para outra pessoa, na chegada, ao reconectar e depois de reiniciar o servidor.
- Conferido e certo: opção desconhecida no banco (`regular_c`) mostra a derivada do id para os dois, e continua gravada depois de andar e salvar.
- Conferido e certo: com o servidor antigo sobre o banco novo, a personagem joga e é salva, outra é criada sem aparência, e na volta a escolha está intacta.
- Conferido e certo: sem mexer em nada, vale o que a prévia mostrava; só com o teclado, escolhe-se tudo e se cria, e o mundo mostra o que foi escolhido.
- Conferido e certo: 40 trocas de opção não acumulam nada na placa (7 buffers, 6 texturas); ao criar, o contexto da prévia é encerrado e o mundo desenha certo na mesma página, também quando se cria antes de a prévia chegar.
- Conferido e certo: sem os modelos, a prévia some e a criação funciona.
- Corpo acima de 1024 bytes responde `invalid_name`, e não `invalid_appearance`; nada é criado, e a página nunca envia isso.
- Pela leitura: a cor da roupa comum é um resto da divisão pela quantidade de cores (`COMMON_DYES`); acrescentar uma cor ao camponês muda a roupa de quem já existe, e `first` não protege disso.
- Pela leitura: a prévia mede a tela uma vez; girar o celular depois a estica de leve.
- Na amostra de cor já escolhida, o foco do teclado quase não se distingue da escolha: os dois são um anel dourado.
- `auth.ts` ficou com o comentário antigo ("The `name` in the body, or an empty string") em cima do novo.
