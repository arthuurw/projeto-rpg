# Appearance

**Approved**: 2026-12-28 - user: "sim" - dito ao TDD de Direção de arte, cuja aprovação o `AGENTS.md` estende a este plano; o dono não viu este arquivo
**Settled mid-build:** none
**Review:** sent at e9a34f8
**Fix pass:** done - os 3 achados: o painel deixa lugar para o "Sair" (1), a recusa rola até a vista (2), e excluir a conta apaga a aparência (3). Das notas: a conta da cor da roupa não muda se o pacote ganhar outra cor, e o foco do teclado se distingue da escolha
**Break the plan:** not run as a round of its own - a porta sem volta (a coluna e os ids das opções) já vem decidida no TDD 4.5 e 4.6 e em D12; a revisão recebe a ordem de atacá-la antes de qualquer integração

## Problem

A cara de cada personagem sai de uma conta sobre o id dele. Quem joga não escolhe nada, e o personagem não parece
seu. Evidência: Design Doc de Direção de arte, resumo, item 2, e fatia Appearance.

Quando isto for entregue, quem cria o personagem escolhe corpo, cabelo e tom de pele, vê o resultado antes, e é
visto assim por todos.

## Must never

Lista do agente, a partir de D9 e D12; o dono não foi perguntado.

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| um personagem que já existe mudar de cara, ou não entrar | coluna vazia quer dizer "derive do id", e a derivação só usa as primeiras opções, contadas em `first` | 4, 6 |
| gravar aparência que não existe | o servidor confere cada parte contra o conteúdo antes de criar | 3 |
| voltar de versão apagar a escolha de alguém | a coluna só é escrita na criação; o que a versão não conhece é mostrado como vazio e fica no banco | 7 |
| a prévia impedir de criar o personagem | ela carrega à parte; se falhar, some, e o formulário segue | 5 |

## External behavior

None - nenhum terceiro é tocado

## Shape

1. in: `apps/client/src/entry.ts` (exists) - o formulário, com a escolha sorteada
2. `apps/client/src/looks-form.ts` (new) e `apps/client/src/render/portrait.ts` (new) - as opções e a prévia
3. `apps/server/src/auth.ts` (exists) - confere contra `packages/content/data/appearance.json` (new)
4. `apps/server/src/db/characters.ts` (exists) - grava na criação e lê na entrada
5. `apps/server/src/game.ts` (exists) - `look` leva a escolha
6. out: `apps/client/src/render/people.ts` (exists) - da escolha, ou do id, ao corpo desenhado

```mermaid
flowchart LR
    F[1. entry.ts] --> P[2. looks-form e portrait]
    F -- POST /characters --> A[3. auth.ts]
    A --> D[(4. character.appearance)]
    D --> G[5. game.ts]
    G -- look --> C[6. people.ts]
    C --> P
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| stored data | coluna nova, vazia para quem já existe; nenhuma linha é migrada |
| readers | a página aberta com a versão 11 recebe a recusa que já existe e recarrega |
| shared code | `loadCharacters` carrega uma vez por página, para a prévia e o mundo; `Arrival` ganha `appearance` - quem o monta: `apps/server/src/server.ts` |

Data:

```mermaid
erDiagram
    character {
        jsonb appearance "novo; body, hair e skin, ou vazio"
    }
```

States: none - a aparência é gravada uma vez e não muda

## Surface

| Method | Route | Purpose | Success | Refused |
| --- | --- | --- | --- | --- |
| POST | `/characters` `{ name, appearance?: { body, hair, skin } }` | cria com a aparência escolhida | `201 { name }` | `400 invalid_appearance`; as recusas de hoje, sem mudança |
| WebSocket | `look.appearance` | as opções escolhidas, ou vazio | mensagem de tick e de entrada | versão 11 é recusada no `hello`, como hoje |

## Landing

| One-way door | Literal shape | Alternative rejected | How to undo |
| --- | --- | --- | --- |
| `character.appearance` | `jsonb`, `{"body": "regular_a", "hair": "parted_black", "skin": "tone_1"}` ou nulo | uma coluna por parte: cada parte nova seria outra migração | a coluna fica sem uso ao voltar de versão |
| ids das opções | `regular_a`, `<corte>_<cor>`, `tone_<n>` em `appearance.json` | número de ordem: trocar a ordem mudaria as pessoas | não se desfaz: a lista só cresce, conferido por teste |

## Criteria

### S1: OPE-29, a pessoa escolhe (P1)

**Acceptance Criteria**

1. WHEN alguém cria o personagem THEN a tela SHALL oferecer corpo, cabelo (corte e cor) e seis tons de pele, e a prévia em 3D SHALL mostrar a escolha com o traje comum
2. WHEN alguém cria sem mexer nas opções THEN SHALL valer a combinação sorteada que a prévia já mostrava
3. IF a aparência enviada tem opção que não existe, falta uma parte ou sobra outra THEN nada SHALL ser criado e a resposta SHALL ser `400 invalid_appearance`
4. IF a aparência não vem no pedido THEN o personagem SHALL ser criado e mostrar a derivada do id
5. IF a prévia não carrega THEN a criação SHALL funcionar mesmo assim
6. The characters criados antes deste marco SHALL entrar no mundo e mostrar a derivada do id, e nova opção no fim da lista SHALL não mudar nenhum deles
7. IF o banco tem opção que esta versão não conhece THEN o personagem SHALL mostrar a derivada do id, e o que está gravado SHALL ficar como está
8. Everyone à vista SHALL ver a mesma aparência, na chegada e depois de reconectar

## Out of scope

| Excluded | Why |
| --- | --- |
| mudar a aparência depois | pede lugar e regra próprios no jogo (Design Doc) |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| cor do cabelo | cinco cores, dentro da opção de cabelo (`buns_red`), escolhidas em um passo à parte | o contrato tem três partes, e cabelo sem cor deixaria todos iguais | n |
| cor da roupa comum | sai da combinação escolhida | a prévia tem de mostrar o que se verá no mundo | n |
| barba | qualquer corpo pode escolher; quem nunca escolheu só a recebe no corpo A | não limitar quem escolhe | n |

**Open questions:** as premissas acima - decididas pelo agente, sem bloquear a construção.

## Answers

none - no question was asked

## Differences from the source

- O TDD 4.5 mostra `"skin": 3` no exemplo e diz, logo abaixo, que cada campo é o id de uma opção; vale o texto: `tone_3` - Confirmed: n

## Sources

- Linear OPE-29 - binding - título e linha da issue
- Linear, Design Doc 7d1b3c05 - binding - fatia Appearance, D9 e D12
- Linear, TDD cea13468 - binding - seções 4.4 a 4.6, 7, 8 e 10
