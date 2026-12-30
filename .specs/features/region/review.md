verified_sha: 1031c50f78283290e18d0b503bed6500478e512e
fix_pass_sha: 5e73bca8146c6ad24350ac0933f3a922cd9bd43b

# Revisão de Region (OPE-40)

## Veredito

**Não atende por inteiro.** Mina, charco e costa ganharam ambiente, nenhum quadrado andável fica mudo, a soma não passa de 2 e as fontes são CC0. Mas a vila, o Cais Velho, o Farol e a Vazante deixaram de soar "como hoje", e a medição de memória pedida pelo TDD não foi feita.

`sound.test.ts` e `credits.test.ts` passaram (33).

## Findings

### 1. Porto Candeia, Cais Velho, Farol e Vazante não soam "como hoje"

O Design Doc diz: "Porto Candeia, Cais Velho, Farol e Vazante: vila e mar, como hoje". Os ambientes novos vazam 6 quadrados para dentro dessas regiões (`WILD_REACH`, `apps/client/src/sound/rules.ts`), e o limite de soma abaixa o mar e a vila que já tocavam. O critério 5 e o teste olham só o meio da vila. A premissa do plano ("sem mudar o meio das regiões que já soavam") é mais fraca que a frase do Design Doc, que prevalece, e está sem confirmação.

Sonda: `Backgrounds.at` de `origin/main` contra o de HEAD, em todos os quadrados andáveis das quatro regiões.

| Região | Quadrados com mata/vento (costa) a 20% ou mais | Maior queda da vila | Maior queda do mar |
| --- | --- | --- | --- |
| Porto Candeia | 357 de 954 | 0,21 | 0,16 |
| Cais Velho | 55 de 160 | 0,03 | 0,03 |
| Farol | 50 de 214 | 0,11 | 0,15 |
| Vazante | 148 de 742 | 0 | 0 |

- `(60,28)`, Porto Candeia: antes `vila 1`; agora `vila 0,82, mina 0,63, costa 0,55`.
- `(16,30)`, Cais Velho: antes `mar 1`; agora `mar 1, costa 0,76`.
- `(23,45)`, Farol: antes `mar 0,52, vila 0,69`; agora os mesmos mais `costa 0,76`.
- `(31,77)`, Vazante: antes `mar 1`; agora `mar 1, costa 0,76`.
- A mina (28 quadrados) e o charco (24) também se ouvem a 20% ou mais dentro de Porto Candeia.

A troca gradual de D18 pode acontecer do lado de fora dessas quatro regiões. Se a intenção é deixar o vazamento, o Design Doc precisa mudar e a escolha precisa estar registrada.

### 2. O total decodificado não foi medido

O TDD (Riscos, "Memória em celular simples") diz que "o total decodificado é medido na fatia Region". Sonda: busca por `decodificad|decoded` em `.specs`, `docs`, `apps/client/src` e `scripts`, e leitura do plano e da mensagem do commit: não há medição registrada. Pela conta (não é medida em aparelho), são 190 s de ambiente em um canal, cerca de 36 MB a 48 kHz em `float32`, mais cerca de 5 MB de efeitos.

## Notes

- Licenças conferidas nas páginas do OpenGameArt: Forest Ambience (TinyWorlds), Loopable Dungeon Ambience (JaggedStone), cricket sounds (syncopika), Frog Croaks (EZduzziteh) e Park ambiences (Thimras) marcam CC0.
- `dungeon_ambient_1.ogg` e `croak_01.mp3` baixados do endereço citado no script têm o resumo esperado.
- Voltas decodificadas de `backgrounds.mp3`: mar, vila, mina e costa não têm trecho abaixo de -54 dBFS; o charco soma 7,65 s abaixo disso em pausas de até 0,35 s entre os cantos, o que vale ouvir (a redução de ruído `afftdn` deixa os vãos quase mudos).
- Não ouvi as gravações; "vento grave e gotas" e "grilos e sapos" foram conferidos só pela descrição das fontes e pelo script.
- Na costa, a mata e o vento tocam inteiros também na beira do mar, somados a ele; o Design Doc só fala de "longe da margem".
- Na mina (49 quadrados), no charco (116) e na costa (758, incluindo praia) o ambiente da região fica abaixo de 1 pelo limite de soma; o critério 4 diz "tocar inteiro".
- `Backgrounds.at` agora percorre, a cada quadro, também todos os quadrados andáveis de três regiões (mais de 3.600); não medi o custo por quadro em aparelho fraco.
- D18: uma região nova fora de `WILD`, mas perto de outro ambiente, passaria no teste só com o que vaza do vizinho.
- `plan.md` traz `**Fix pass:**` em branco, a preencher depois desta revisão.
