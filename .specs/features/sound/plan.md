# Sound

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at 56978c3
**Fix pass:** done - os 4 achados: página que perdeu o personagem, foi banida ou ficou velha cala (1); o que se andou com a aba escondida não soa na volta (2); lama e leito têm passo molhado próprio, feito aqui sobre o passo do Kenney, para manter um autor por família (3); a voz se disputa pela distância, como diz o Design Doc, e o critério 5 foi corrigido (4). Das notas, também: coletar e subir de nível soam os dois, e o golpe que mata soa para quem já acordou na vila
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: o som é do cliente, e a preferência fica no navegador

## Problem

O jogo é mudo: golpe, mina, forja e mar não fazem barulho, e quem olha para outra janela não sabe que apanhou.
Evidência: Design Doc de Direção de arte, "O que o código faz hoje" ("não há nenhum arquivo de som").

Quando isto for entregue, o mundo se ouve, cada um ouve mais o que está perto, e a pessoa manda no volume.

## Must never

Lista do agente, a partir do Design Doc e do TDD; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| som antes de a pessoa tocar na página, ou com a aba escondida | o contexto de áudio só nasce em um clique ou tecla, e é suspenso quando a aba se esconde | 6, 7 |
| cem pessoas virarem barulho, ou pesarem no computador | teto de 16 vozes; a mais distante cede, e o que é mais distante que todas nem começa | 5 |
| som pesar na primeira carga, ou impedir de jogar | os arquivos só são pedidos depois do primeiro gesto; se faltarem, o jogo segue mudo | 6, 9 |
| arte sem licença | só CC0 ou feito aqui, com linha em `CREDITS.md`, conferida por teste | 10 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| o navegador só deixa tocar depois de um gesto da pessoa | doc | https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay |
| os acervos usados são CC0 | doc | páginas do OpenGameArt citadas em `CREDITS.md`, licença "CC0" em cada uma, lidas em 2026-12-28; `license.txt` no pacote do Kenney |

## Shape

Reusa o que a página já sabe do mundo (`WorldState`) e o andar suavizado (`Motion`). O que se ouve, a que
distância e quem cede a voz são regras puras em `apps/client/src/sound`, que o `vitest` alcança; o alto-falante só
as obedece.

1. in: acervos CC0 -> `scripts/assets/build.ts` (exists) - corta, iguala o volume e junta em dois arquivos
2. in: mensagem do servidor -> `apps/client/src/world-state.ts` (exists) - enfileira golpes, ganhos e trocas de mão
3. regras do som (new) - passos, trabalho, golpes, interface e ambiente viram pedidos com distância
4. vozes (new) - quem toca e quem cede
5. alto-falante (new) - toca, muda o volume, cala com a aba
6. `apps/client/src/main.ts` (exists) - liga as peças e o controle de volume
7. out: som, e a preferência no navegador

```mermaid
flowchart LR
    A[1. scripts/assets/build.ts] --> F[5. alto-falante]
    W[2. world-state.ts] --> R[3. regras do som]
    R --> V[4. vozes]
    V --> F
    M[6. main.ts] --> F
    M --> P[(7. preferencia no navegador)]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | uma chave no `localStorage`; nada no servidor |
| readers | `WorldState` ganha a fila `noises`, só do som, como manda AD-056 |
| shared code | `sendFile` passa a dizer o tipo de `.mp3` - callers (`grep -rn "sendFile"`): `apps/server/src/server.ts` |

Data: none - nada gravado no servidor é tocado

```mermaid
stateDiagram-v2
    [*] --> Mudo
    Mudo --> Tocando : primeiro clique ou tecla
    Tocando --> Suspenso : aba escondida
    Suspenso --> Tocando : aba visivel
    Tocando --> [*] : sair do mundo
```

## Surface

None - nothing consumed outside

## Landing

None - reverter o pull request desfaz; a chave no navegador sobra sem uso

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-35, o mundo se ouve (P1)

Do acervo ao alto-falante.

**Acceptance Criteria**

1. WHILE alguém anda à vista THEN o jogo SHALL tocar os passos dessa pessoa, com o som do chão que ela pisa
   - cais → madeira; praça → duro; grama e areia → macio; lama e leito → molhado
2. WHEN um golpe acerta, erra ou mata um monstro THEN o jogo SHALL tocar um som próprio de cada caso, e arma SHALL soar diferente de soco
3. WHILE alguém minera, forja, cozinha ou pesca à vista THEN o jogo SHALL repetir o som desse trabalho; WHEN quem joga coleta algo, sobe de nível, recebe ou gasta moedas, ou muda o que carrega THEN SHALL tocar o som disso; WHEN um botão é clicado THEN SHALL tocar um clique
4. The volume de cada som SHALL cair com a distância de quem joga, até zero a 16 quadrados
5. The game SHALL tocar no máximo 16 sons ao mesmo tempo, fora o ambiente; o mais distante SHALL ceder a um mais próximo, e um som mais distante que todos SHALL não tocar
6. WHILE ninguém clicou nem teclou na página THEN nada SHALL tocar nem ser baixado; IF os sons não puderem ser baixados THEN o jogo SHALL seguir mudo, sem aviso de erro, e SHALL tentar de novo no próximo gesto
7. WHILE a aba está escondida THEN nada SHALL tocar, e o que aconteceu nesse tempo SHALL não tocar depois; WHEN quem joga sai do mundo THEN o som SHALL acabar

### S2: OPE-35, a vila e o mar têm ambiente (P2)

O som de fundo diz onde se está.

**Acceptance Criteria**

8. WHILE quem joga está perto do mar THEN SHALL ouvir ondas, mais fortes na margem; WHILE está em Porto Candeia THEN SHALL ouvir a vila; longe dos dois, cada um SHALL sumir aos poucos, sem corte
   - no cais → ondas no máximo; na praça → vila no máximo; na mina → quase silêncio

### S3: OPE-35, a pessoa manda no volume (P1)

O controle está sempre na tela do jogo.

**Acceptance Criteria**

9. The world screen SHALL mostrar um botão de mudo e um controle de volume, que começam em metade; WHEN a pessoa muda um dos dois THEN SHALL valer na hora e ser lembrado neste navegador; IF o que está guardado não servir, ou o navegador não deixar guardar, THEN SHALL valer metade
10. The scene SHALL continuar com a primeira carga abaixo de 30 MB, e todo som SHALL ter linha em `CREDITS.md`

## Out of scope

| Excluded | Why |
| --- | --- |
| música | Design Doc, fora do marco |
| som à esquerda ou à direita conforme a posição | o Design Doc pede só a distância |
| volumes separados para efeito e ambiente | um controle basta para o alfa |

## Assumptions

Os dois defaults do Design Doc (acervos CC0, um autor por família; volume pela metade) foram aprovados com ele. As
linhas abaixo são do agente, pela regra "tome a mais fácil de reverter"; por isso ficam com `n`.

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| famílias e autores | passos e interface: Kenney; golpes e trabalho: rubberduck; mar: jasinski; vila: Thimras; nível e passo molhado: feitos aqui | um autor por família, como o default pede | n |
| formato | MP3 | todo navegador atual o lê; OGG falha em Safari antigo | n |

**Open questions:** as duas premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

None - the product matches the source

## Sources

- Linear OPE-35 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Sound, D15
- Linear, TDD cea13468 - binding - seções 4.1, 4.2, 7, 8 e 9
