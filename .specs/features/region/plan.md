# Region

**Approved**: 2026-12-29 - user: "aprovo o TDD de som, pode publicar no Linear" - dito ao TDD de Som, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at 7558abb
**Fix pass:** done - os ambientes novos vazavam para Porto Candeia, Cais Velho, Farol e Vazante: agora entram do lado de fora, ao longo de 5 quadrados, com teste; o total decodificado foi medido
**Break the plan:** not owed - nenhuma escrita em terceiro e nenhuma porta sem volta: o som é do cliente

## Problem

Mina, charco e o interior da costa não têm ambiente: 1.777 de 5.688 quadrados andáveis (31%) ficam mudos.
Evidência: Design Doc de Som, seção Evidência.

Quando isto for entregue, nenhum lugar onde se anda fica em silêncio.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| região nova entrar muda | teste sobre todos os quadrados andáveis do mapa | 1 |
| gravação sem licença CC0 confirmada entrar no jogo | página de cada acervo conferida, resumo SHA-256 no script e linha em `CREDITS.md` | 7 |
| a soma passar do dobro de um ambiente sozinho | a soma é reduzida por igual | 3 |

## External behavior

None - os acervos são baixados à mão e conferidos por resumo; o jogo não chama terceiro

## Shape

Reusa `Backgrounds` e a tabela de voltas de `sounds.json`; as regras ficam em `sound/rules`, que o `vitest` alcança.

1. in: `scripts/assets/sounds` (exists) - monta mais três voltas em `backgrounds.mp3`
2. `sound/rules` (exists) - volume de cada ambiente pela distância até a região
3. out: `sound/speaker` (exists) - toca cada volta no volume dado

```mermaid
flowchart LR
    A[1. scripts/assets/sounds] --> C[3. sound/speaker]
    B[2. sound/rules] --> C
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | nothing to migrate |
| readers | `?debug` passa a mostrar `mine`, `marsh` e `coast` |
| shared code | none |

Data: none - nada gravado é tocado

States: none - nada aqui passa por estados

## Surface

None - nothing consumed outside

## Landing

None - reverter o pull request desfaz tudo

- Nothing else in this change is hard to reverse

## Criteria

### S1: OPE-40, mina, charco e costa (P1)

**Acceptance Criteria**

1. WHEN alguém está em qualquer quadrado andável THEN algum ambiente SHALL tocar a pelo menos 20% do volume dele
2. WHEN alguém anda um quarto de quadrado em qualquer direção THEN nenhum ambiente SHALL mudar mais que 8%
3. WHEN ambientes se somam THEN a soma SHALL não passar de 2
4. WHEN alguém está na mina, no charco ou no interior da costa THEN o ambiente daquela região SHALL tocar inteiro
5. WHEN alguém está no meio de Porto Candeia THEN SHALL tocar a vila, sem mina, charco nem costa
6. WHEN a volta de cada ambiente recomeça THEN SHALL não haver degrau nem silêncio; cada volta tem até 40 s e os arquivos somam até 2 MB
7. WHEN um arquivo de som entra THEN as fontes SHALL estar em `CREDITS.md`, todas CC0

8. WHEN alguém está em Porto Candeia, Cais Velho, Farol ou Vazante THEN SHALL tocar só a vila e o mar

## Out of scope

| Excluded | Why |
| --- | --- |
| esquerda e direita | é Direction |
| fontes de som no mapa | recusada no Design Doc |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| fontes de mata e brejo | trocadas: vento de Thimras, mata de TinyWorlds, grilos de syncopika e sapos de EZduzziteh, no lugar do pacote publicado por yorgen | a gravação de mata dele é de maciej janasik (radio aporee), marcada "Public Domain Mark" e não CC0, e a de grilos e sapos não tem autor; o Design Doc manda trocar o que não se confirma | n |
| até onde um ambiente novo vaza | 6 quadrados além da região dele, nunca para dentro de Porto Candeia, Cais Velho, Farol ou Vazante, onde entra do lado de fora ao longo de 5 quadrados | o Design Doc diz que essas quatro soam "como hoje" | n |
| ambiente sob o limite de soma | reduzidos por igual | mantém a proporção entre eles | n |

## Measured

Som decodificado no Chromium a 48 kHz, um canal: ambientes 190 s, 36,5 MB; efeitos 25 s, 4,8 MB. Total 41 MB. Arquivos: 1,7 MB.
