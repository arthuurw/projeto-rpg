# Ambiente e testes

O que as sessões da fábrica aprenderam sobre as máquinas em que rodam. As regras de trabalho ficam no `AGENTS.md`.

## Na nuvem

- **PostgreSQL:** já instalado, mas desligado; `service postgresql start`. Na primeira vez, defina a senha: `su postgres -c "psql -c \"ALTER USER postgres PASSWORD 'postgres'\""`.
- **GitHub:** `gh pr` é recusado; use `gh api repos/arthuurw/projeto-rpg/...`. Integre de dentro de um checkout com o remoto `origin`: sem ele, a trava não lê o CI e recusa.
- **Documentação em site bloqueado:** leia a fonte oficial no GitHub, como `github/docs` e `discord/discord-api-docs`.

## Antes de enviar

O CI não gasta franquia, mas demora: rode nesta máquina `npm run check` e os testes de navegador que a mudança toca.

## CI vermelho

Leia no log o que a página mostrava antes de supor causa. A máquina de lá desenha a poucos quadros por segundo; `taskset -c 0,1` aproxima daqui.

## Sem placa de vídeo

Confira chamadas de desenho e triângulos; nunca conclua sobre quadros por segundo.

## Teste de navegador

- Espere a condição, não um tempo fixo. Antes de integrar um teste novo, repita-o com `--repeat-each 10`.
- O personagem novo nasce em lugar sorteado: escolha o alvo a partir de onde ele está, ou ande antes com `walk`, para que nenhum painel ou personagem receba o clique.
- Clique com `clickTile`, de `e2e/helpers.ts`.
